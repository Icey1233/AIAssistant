"use strict";

async function migrationList(client, root) {
  const query = { prefix: root, "max-keys": 1000 };
  const entries = new Map();
  do {
    const page = await client.list(query);
    for (const { name, etag, size } of page.objects || []) {
      if (!name.startsWith(root) || !etag) throw new Error("无法确认文件版本。");
      const path = name.slice(root.length);
      // These are disposable plaintext mailbox polling locks, never mailbox content.
      if (/^mail\/[^/]+\/checks\/\d+-\d+$/.test(path) && Number(size) === 1) continue;
      if (path.endsWith("/") && Number(size) === 0) continue;
      if (!/^(devices\/[^/]+\.bin|files\/[0-9a-f]{64}|mail\/.+)$/.test(path)) {
        throw new Error("发现无法识别的云端文件，已停止。");
      }
      entries.set(path, etag);
    }
    if (page.isTruncated && (!page.nextMarker || page.nextMarker === query.marker)) {
      throw new Error("文件列表不完整。");
    }
    query.marker = page.isTruncated ? page.nextMarker : null;
  } while (query.marker);
  return entries;
}

function sameInventory(before, after) {
  return before.size === after.size && [...before].every(([name, tag]) => after.get(name) === tag);
}

async function copyMigration(session, dest, target, progress) {
  const source = await cloudClient(session);
  const root = cloudRoot(session);
  const next = cloudRoot(target);
  const files = await migrationList(source, root);
  if (!files.has("devices/" + session.id + ".bin") || !session.last) {
    throw new Error("未找到本机同步记录，请先完成一次同步。");
  }
  if ((await migrationList(dest, next)).size) throw new Error("新目录非空，已停止。");
  let count = 0;
  const verified = new Map();
  for (const [path] of files) {
    if (!activeLogin(session)) throw new Error("登录已过期。");
    progress("正在复制并核对 " + (++count) + " / " + files.size);
    const from = root + path;
    const to = next + path;
    const bytes = await cloudDecrypt(session.key, from, (await source.get(from)).content);
    const hash = await cloudDigest(bytes);
    if (path.startsWith("devices/")) {
      const snapshot = JSON.parse(new TextDecoder().decode(bytes));
      if (snapshot.format !== storageKey || !Array.isArray(snapshot.records)) throw new Error("快照不完整。");
      validate(snapshot.projects);
      if (path === "devices/" + session.id + ".bin" && hash !== session.last) throw new Error("本机同步版本发生变化。");
      for (const item of snapshot.records) {
        for (const file of item.files || []) {
          if (!files.has("files/" + file.digest)) throw new Error("快照引用的附件缺失。");
        }
      }
    }
    if (path.startsWith("files/") && path !== "files/" + hash) throw new Error("原附件校验失败。");
    const body = await cloudEncrypt(target.key, to, bytes);
    await dest.put(to, body, { headers: { "x-oss-forbid-overwrite": "true" } });
    const result = await dest.get(to);
    const check = await cloudDecrypt(target.verifyKey, to, result.content);
    if (await cloudDigest(check) !== hash) throw new Error("副本校验失败。");
    verified.set(path, result.res?.headers?.etag?.replaceAll('"', ""));
  }
  const copied = await migrationList(dest, next);
  if (copied.size !== files.size || [...verified].some(([name, tag]) =>
      !copied.has(name) || (tag && copied.get(name).replaceAll('"', "") !== tag))) {
    throw new Error("新目录文件发生变化，请重试。");
  }
  if (!sameInventory(files, await migrationList(source, root))) throw new Error("原资料有更新，请重新同步后再试。");
  return count;
}

async function openMigration() {
  const session = cloudSession;
  if (!activeLogin(session) || (session.generation ?? 2) !== 2 || migrationBusy) return;
  const dialog = el("dialog");
  const form = el("form", "stack");
  const status = el("p");
  status.setAttribute("role", "status");
  const id = (await cloudDigest(encoder.encode("approve-v3:" + session.token))).slice(0, 24);
  const code = el("code", "", id);
  code.style.userSelect = "all";
  const fields = ["新密码（至少 12 位）", "再次输入新密码"].map(label => {
    const input = el("input");
    input.type = "password";
    input.autocomplete = "new-password";
    input.placeholder = label;
    input.setAttribute("aria-label", label);
    input.required = true;
    input.minLength = 12;
    input.maxLength = 256;
    input.style.fontSize = "16px";
    return input;
  });
  const label = el("label", "check-field", "已保存备份，其他设备已停止编辑和同步");
  const checkbox = el("input");
  checkbox.type = "checkbox";
  checkbox.required = true;
  label.prepend(checkbox);
  const submit = el("button", "primary", "校验副本并重设密码");
  submit.type = "submit";
  const cancel = button("取消", () => dialog.close());
  form.append(el("h2", "", "保留数据并重设密码"),
    el("p", "", "请先在阿里云确认下方设备标识。旧资料保留，复制并核对成功后，所有设备需用新密码登录。"),
    code, ...fields, label, status, submit, cancel);
  form.style.cssText = "display:grid;gap:14px;padding:18px;overflow-wrap:anywhere";
  dialog.style.width = "min(420px, 94vw)";
  dialog.append(form);
  dialog.oncancel = event => { if (migrationBusy) event.preventDefault(); };
  dialog.onclose = () => { form.reset(); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  form.onsubmit = async event => {
    event.preventDefault();
    if (migrationBusy) return;
    if (fields[0].value !== fields[1].value || !fields[0].value.trim()) {
      status.textContent = "请确认两次输入相同，不能全为空格。";
      return;
    }
    if (!activeLogin(session) || cloudBusy || cloudPending || mailBusy.size || !session.last ||
        !cloudStatus.startsWith("已同步")) {
      status.textContent = "请取消，等设备同步完成后再试。";
      return;
    }
    migrationBusy = submit.disabled = cancel.disabled = true;
    fields.forEach(input => { input.disabled = true; });
    clearTimeout(mailTimer);
    clearTimeout(cloudTimer);
    let committing = false;
    const progress = text => { status.textContent = text; };
    try {
      progress("正在检查设备授权…");
      const token = session.token;
      const { salt, auth } = await authRequest("stage", { token });
      const { proof, key } = await loginKeys(fields[0].value, salt);
      const check = await loginKeys(fields[1].value, salt);
      if (proof !== check.proof) throw new Error("新密码校验失败。");
      const dest = makeCloudClient(auth);
      const target = { generation: 3, salt, key, verifyKey: check.key };
      const snapshotHash = async () => cloudDigest(encoder.encode(JSON.stringify(await localSnapshot(new Map()))));
      const before = await snapshotHash();
      const count = await copyMigration(session, dest, target, progress);
      if (before !== await snapshotHash() || !activeLogin(session)) throw new Error("本机资料或登录状态已变化。");
      progress("已核对 " + count + " 个文件，正在切换登录…");
      committing = true;
      const result = await authRequest("activate", { token, salt, proof });
      if (!result.migrated) throw new Error();
      form.reset();
      dialog.close();
      lockAccount();
      await restoreLogin();
      message(loginError, "密码已重设，已核对 " + count + " 个文件。请使用新密码登录。");
    } catch (error) {
      if (committing) {
        progress("请在另一台设备用新密码确认结果。旧目录仍保留，请勿重复提交。");
        submit.hidden = true;
        cancel.textContent = "关闭";
      } else {
        const reason = { 403: "请先在阿里云确认本机标识。", 400: "登录服务还未更新。", 401: "登录已过期。" };
        progress((reason[error.status] || cloudError(error)) + " 未切换密码。");
      }
    } finally {
      migrationBusy = submit.disabled = cancel.disabled = false;
      fields.forEach(input => { input.disabled = false; });
      planMail();
    }
  };
}
