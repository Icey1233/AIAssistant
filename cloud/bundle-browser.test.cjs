"use strict";

// Node 20+ exposes the same Blob, File and Streams primitives used in the browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const zip = require("../skills/vendor/zip-native.min.js");
global.window = { zip };
require("../skills/bundle.js");
const { fromFolder, fromZip, toZip, validate } = window.SkillBundle;
const MiB = 1024 * 1024;
const data = value => Buffer.from(value).toString("base64");
const main = { path: "SKILL.md", data: data("\ufeff# 示例\r\n") };
const binary = { path: "bin/run", data: data([0, 10, 128, 255]), executable: true };
const bundle = { name: "示例", files: [main, binary, { path: "空文件", data: "" }] };
const local = (path, value) => ({ path, file: new File([value], path.split("/").at(-1)) });

async function archive(entries) {
  const writer = new zip.ZipWriter(new zip.BlobWriter(), { useWebWorkers: false, dataDescriptor: false });
  for (const [path, text, options] of entries) {
    await writer.add(path, text == null ? undefined : new zip.TextReader(text), options);
  }
  return new File([await writer.close()], "demo.zip");
}

test("round trip preserves root folder, binary, BOM, CRLF, executable mode and empty files", async () => {
  const blob = await toZip(bundle);
  assert.equal(blob.type, "application/zip");
  assert.deepEqual(await fromZip(blob), bundle);
  assert.deepEqual(await fromZip(new File([blob], "other.zip")), bundle);
  const reader = new zip.ZipReader(new zip.BlobReader(blob), { useWebWorkers: false });
  const contents = await reader.getEntries();
  assert.deepEqual(contents.map(e => e.filename), ["示例/SKILL.md", "示例/bin/run", "示例/空文件"]);
  assert.deepEqual(contents.map(e => e.unixExternalUpper), [0o100644, 0o100755, 0o100644]);
  await reader.close();
});

test("flat ZIP, explicit directories, macOS metadata and folder picker", async () => {
  const flat = await archive([
    ["__MACOSX/._SKILL.md", "x"], ["SKILL.md", "ok", { level: 0 }], [".DS_Store", "x"],
    ["docs/", null, { directory: true }], ["docs/Cafe\u0301.txt", "示例"],
  ]);
  const expected = { name: "demo", files: [
    { path: "SKILL.md", data: data("ok") }, { path: "docs/Café.txt", data: data("示例") },
  ] };
  assert.deepEqual(await fromZip(flat), expected);
  assert.deepEqual(await fromFolder([
    local("demo/SKILL.md", "ok"), local("demo/docs/Cafe\u0301.txt", "示例"),
    local("demo/.DS_Store", "x"), local("demo/__MACOSX/junk", "x"),
  ]), expected);
  const nested = await archive([["demo/", null, { directory: true }], ["demo/SKILL.md", "ok"]]);
  assert.deepEqual((await fromZip(nested)).files, [expected.files[0]]);
});

test("rejects ambiguous roots, symlinks, duplicate files and directory conflicts", async () => {
  await assert.rejects(fromFolder([local("demo/SKILL.md", "x"), local("other/x", "y")]));
  await assert.rejects(fromZip(await archive([["two/levels/SKILL.md", "missing"]])));
  await assert.rejects(fromZip(await archive([["SKILL.md", "ok"], ["link", "target", { unixMode: 0o120777 }]])), /符号链接/);
  for (const paths of [["skill.md"], ["foo", "foo/x"], ["foo/x", "foo"], ["lib/a", "Lib/b"], ["é", "e\u0301"]]) {
    await assert.rejects(fromZip(await archive([["SKILL.md", "ok"], ...paths.map(p => [p, "x"])])));
  }
});

test("rejects invalid paths, malformed data, empty or non-UTF8 Markdown, invalid flags", async () => {
  for (const path of ["", "/abs", "a/../b", "a//b", "./f", "a\\b", "a\0b", "C:/x", "com1.txt", "x.", "x ",
    "\ud800", "奶".repeat(86), "a".repeat(241), "a/".repeat(16) + "x"]) {
    assert.throws(() => validate({ name: "demo", files: [main, { path, data: "" }] }), /[\u4e00-\u9fff]/);
  }
  for (const name of ["../a", "", "a".repeat(101), "NUL"]) assert.throws(() => validate({ ...bundle, name }));
  for (const body of ["", data(" \n"), data([0xff]), data("a\0b"), "YQ", "YQ==\n", "YR=="]) {
    assert.throws(() => validate({ name: "demo", files: [{ ...main, data: body }] }));
  }
  assert.throws(() => validate({ name: "demo", files: [main, { ...binary, executable: 1 }] }));
  assert.throws(() => validate({ ...bundle, unexpected: 1 }));
  assert.throws(() => validate({ name: "demo", files: [{ ...main, unexpected: 1 }] }));
  await assert.rejects(fromFolder([local("demo/SKILL.md", new Uint8Array([0xc3, 0x28]))]), /UTF-8/);
});

test("checks limits before loading files or decompressing data", async () => {
  const neverRead = size => ({ size, arrayBuffer() { assert.fail("unexpected read"); } });
  await assert.rejects(fromZip(neverRead(5 * MiB + 1)), /5 MiB/);
  await assert.rejects(fromFolder([{ path: "demo/SKILL.md", file: neverRead(MiB + 1) }]), /1 MiB/);
  await assert.rejects(fromFolder(Array.from({length: 257}, (_,i) => ({ path: "demo/" + i, file: neverRead(1) }))), /256/);
  await assert.rejects(fromZip(await archive([["SKILL.md", "x"], ["large", "a".repeat(3 * MiB)]])), /3 MiB/);
  assert.throws(() => validate({ name: "demo", files: [{...main, data: data("x".repeat(MiB + 1))}] }), /1 MiB/);
});

test("rejects corrupt CRC, unsafe or invalid UTF-8 names and understated decompressed length", async () => {
  const input = await archive([["SKILL.md", "a".repeat(2048)]]);
  const original = Buffer.from(await input.arrayBuffer());
  const central = original.indexOf(Buffer.from("504b0102", "hex"));
  assert(central > 0);
  for (const change of [
    // Both headers agree. The stream and CRC checks must still catch the mismatch.
    bytes => { bytes[14] ^= 1; bytes[central + 16] ^= 1; },
    bytes => { bytes.writeUInt32LE(1, 22); bytes.writeUInt32LE(1, central + 24); },
    bytes => { bytes[30] = bytes[central + 46] = 0xff; },
    bytes => { bytes.write("../", 30); bytes.write("../", central + 46); },
    bytes => { bytes.write("../", 30); },
  ]) {
    const bytes = Buffer.from(original);
    change(bytes);
    await assert.rejects(fromZip(new File([bytes], "demo.zip")), /ZIP/);
  }
});
