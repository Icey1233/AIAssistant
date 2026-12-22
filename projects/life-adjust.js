"use strict";

const adjustableLifeFields = ["title", "section", "related", "cycle", "weekday", "weekdays", "time", "endTime", "note", "order", "dayType", "route", "essential"];

function checkLifeAdjustment(change) {
  const { sourceKey, category, before, after } = change || {};
  if (typeof sourceKey !== "string" || !sourceKey || sourceKey.trim() !== sourceKey ||
      !["routine", "check", "chore"].includes(category)) throw new Error("请检查作息来源编号和分类。");
  const fields = Object.keys(after || {});
  if (!fields.length || fields.some(key => !adjustableLifeFields.includes(key)) ||
      (before !== null && (Object.keys(before || {}).length !== fields.length || fields.some(key => !Object.hasOwn(before, key))))) {
    throw new Error("请检查作息调整前后的字段。");
  }
  if (fields.includes("cycle") && !lifeCycles.includes(after.cycle)) throw new Error("请选择重复周期。");
  return fields;
}

async function applyLifeAdjustments(data) {
  requireLifeSpace();
  if (data?.format !== "life-adjust-v1" || !Array.isArray(data.changes)) throw new Error("作息调整文件格式有误。");
  const recordsBySource = new Map();
  const ids = new Set();
  for (const item of allRecords) {
    ids.add(item.id);
    if (item.kind !== "life" || !item.sourceKey) continue;
    recordsBySource.set(item.sourceKey, recordsBySource.has(item.sourceKey) ? null : item);
  }

  const batch = [];
  const seen = new Set();
  for (const change of data.changes) {
    const fields = checkLifeAdjustment(change);
    const { sourceKey, category, before, after } = change;
    if (seen.has(sourceKey)) throw new Error("作息调整文件中有重复的来源编号。");
    seen.add(sourceKey);
    const current = recordsBySource.get(sourceKey);
    const id = "life:source:" + sourceKey;
    if (before === null && current === undefined && !ids.has(id)) {
      batch.push(newLifeRecord({ ...after, category, sourceKey }, id));
      continue;
    }
    const title = current?.title || before?.title || after.title || sourceKey;
    if (!current || current.removed || current.group !== "personal" || current.category !== category) {
      throw new Error("「" + title + "」已删除、缺失或来源不唯一，整批调整已取消。");
    }
    // Compare only the targeted fields. Checkmarks and unrelated edits belong to the live record.
    const matches = values => fields.every(key => {
      if (key === "weekdays") return JSON.stringify(current.weekdays || []) === JSON.stringify(values.weekdays);
      const fallback = key === "weekday" || key === "order" ? 0 : "";
      return (current[key] ?? fallback) === values[key];
    });
    if (matches(after)) continue;
    if (!before || !matches(before)) throw new Error("「" + title + "」已修改，整批调整已取消。");
    const next = { ...current, ...after, updated: Math.max(Date.now(), current.updated + 1) };
    validateLife(next);
    batch.push(next);
  }
  for (const profile of data.cats || []) {
    const { title, sex, birthday, weight, day } = profile;
    if (typeof title !== "string" || !title.trim() || !["公", "母", "未知"].includes(sex) ||
        !validDay(day) || !validDay(birthday) || birthday > day) throw new Error("请核对猫咪档案。");
    const id = "cat:profile:" + title.trim() + ":" + birthday;
    if (ids.has(id)) continue;
    if (catProfiles().some(cat => cat.title === title.trim())) throw new Error("猫咪已建档，请核对姓名。");
    const base = { kind: "cat", group: "personal", updated: Date.now(), day, files: [] };
    const cat = { ...base, id, title: title.trim(), type: "档案", sex, birthday };
    const first = { ...base, id: id + ":weight:" + day, parent: id, title: "体重", type: "体重", weight };
    validateCat(cat);
    validateCat(first);
    ids.add(id);
    batch.push(cat, first);
  }
  if (batch.length) await persist(batch);
  return batch.length;
}
