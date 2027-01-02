import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { isDeepStrictEqual, promisify } from "node:util";
import { attempt, integer, requireThat, setting } from "./local.mjs";
import { hashFile } from "./objects.mjs";

const execute = promisify(execFile);
const windows = process.platform === "win32";
const archivePath = (folder) => join(folder, "chat.archive");

function localPath(value) {
  return isAbsolute(value) && !/^[\\/]{2}/.test(value) && (!windows || /^[a-z]:[\\/]/i.test(value));
}

function dockerHost() {
  const fallback = windows ? "npipe:////./pipe/docker_engine" : "unix:///var/run/docker.sock";
  const host = process.env.DOCKER_HOST ?? fallback;
  const tcp = /^tcp:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)$/.exec(host);
  if (tcp) {
    integer(tcp[1], 65535);
    requireThat(
      ["1", "true"].includes(process.env.DOCKER_TLS_VERIFY) &&
        localPath(setting("DOCKER_CERT_PATH")),
      "本机 Docker 的 TCP 连接须启用 TLS 验证并指定本机证书目录。",
    );
    return { host, tls: true };
  }
  requireThat(
    /^unix:\/\/\/(?!\/)[\w./-]+$/.test(host) || /^npipe:\/\/\/\/\.\/pipe\/[\w.-]+$/.test(host),
    "只允许本机 Docker 套接字、命名管道或启用 TLS 的回环端口。",
  );
  return { host, tls: false };
}

function database(name) {
  const value = setting(name);
  requireThat(
    /^[a-z][a-z0-9_-]{0,62}$/i.test(value) && !/^(admin|config|local|test)$/i.test(value),
    "请指定本次演练专用的对话库名。",
  );
  return value;
}

function configured() {
  return ["OPS_MONGO_CONTAINER", "OPS_MONGO_DATABASE", "OPS_RESTORE_MONGO_DATABASE"].some(
    (name) => process.env[name] !== undefined,
  );
}

function docker(folder) {
  const container = setting("OPS_MONGO_CONTAINER");
  requireThat(/^[a-z0-9][a-z0-9_.-]{0,127}$/i.test(container), "请核对本机 MongoDB 容器名。");
  const program = process.env.OPS_DOCKER;
  requireThat(
    program === undefined || (localPath(program) && (!windows || /\.exe$/i.test(program))),
    "OPS_DOCKER 须为本机 Docker 可执行文件的绝对路径。",
  );
  const { host, tls } = dockerHost();
  const env = {};
  for (const name of ["PATH", "SYSTEMROOT", "TEMP", "TMP", "LANG"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  // 显式指定引擎和未使用的配置路径，不继承上下文、代理或应用凭据。
  const args = ["--host", host, "--config", join(folder, randomUUID())];
  if (tls) {
    args.push("--tlsverify");
    env.DOCKER_TLS_VERIFY = "1";
    env.DOCKER_CERT_PATH = setting("DOCKER_CERT_PATH");
  }
  return {
    program: program ?? "docker",
    options: { env, timeout: 600_000, killSignal: "SIGKILL", windowsHide: true },
    args: (input) => [
      ...args,
      "exec",
      ...(input ? ["-i"] : []),
      container,
      "timeout",
      "--kill-after=5s",
      "540s",
    ],
  };
}

async function inspect(client, name, script) {
  return attempt("无法核对对话库，请检查本机 Docker、容器、mongosh 和访问权限。", async () => {
    const args = [
      ...client.args(false),
      "mongosh",
      "--quiet",
      "--norc",
      "mongodb://127.0.0.1:27017/" + name + "?directConnection=true",
      "--eval",
      script,
    ];
    const { stdout } = await execute(client.program, args, client.options);
    return JSON.parse(stdout);
  });
}

// 在容器内按主键顺序逐条计算摘要。交给宿主的核对结果里没有消息或个人资料。
const summarize = `
  const collections = [];
  const infos = db.getCollectionInfos();
  if (infos.some(entry => entry.type !== "collection" || entry.name.startsWith("system."))) quit(2);
  for (const name of infos.map(entry => entry.name).sort()) {
    const hash = require("crypto").createHash("sha256");
    let documents = 0;
    db.getCollection(name).find().sort({_id: 1}).forEach(document => {
      hash.update(EJSON.stringify(document, {relaxed: false})).update("\\n");
      documents++;
    });
    collections.push({ name, documents, digest: hash.digest("hex") });
  }
  print(JSON.stringify(collections));
`;

function validateCollections(items) {
  requireThat(
    Array.isArray(items) &&
      ["conversations", "messages"].every((name) => items.some((item) => item?.name === name)) &&
      items.every(
        (item) =>
          typeof item?.name === "string" &&
          Number.isSafeInteger(item.documents) &&
          item.documents >= 0 &&
          /^[a-f0-9]{64}$/.test(item.digest),
      ),
    "没有完整的对话和消息集合，请核对 LibreChat 的库名和备份。",
  );
}

async function transfer(client, path, command, input) {
  const message = input
    ? "对话库恢复失败，请保留现场，检查工具、空间和权限后换新库重试。"
    : "对话库导出失败，请检查工具、空间和权限。";
  await attempt(message, async () => {
    const child = spawn(client.program, [...client.args(input), ...command], {
      ...client.options,
      stdio: input ? ["pipe", "ignore", "ignore"] : ["ignore", "pipe", "ignore"],
    });
    const closed = once(child, "close");
    const streaming = input
      ? pipeline(createReadStream(path), child.stdin)
      : pipeline(child.stdout, createWriteStream(path, { flags: "wx", mode: 0o600, flush: true }));
    try {
      const [[status]] = await Promise.all([closed, streaming]);
      requireThat(status === 0, message);
    } catch (error) {
      child.kill("SIGKILL");
      await Promise.allSettled([closed, streaming]);
      throw error;
    }
  });
}

export async function dumpMongo(folder) {
  if (!configured()) return;
  const client = docker(folder);
  const source = database("OPS_MONGO_DATABASE");
  const collections = await inspect(client, source, summarize);
  validateCollections(collections);
  const command = ["mongodump", "--host=127.0.0.1", "--archive", "--quiet", "--db=" + source];
  await transfer(client, archivePath(folder), command, false);
  const archive = await hashFile(archivePath(folder));
  requireThat(archive.size > 0, "对话备份为空，请检查导出工具。");
  const after = await inspect(client, source, summarize);
  requireThat(isDeepStrictEqual(after, collections), "对话库正在变化，请暂停写入后重新备份。");
  return { source, collections, archive };
}

async function assertEmpty(client, target) {
  const empty = await inspect(
    client,
    target,
    `
    const names = db.adminCommand({listDatabases: 1, nameOnly: true, authorizedDatabases: false}).databases;
    const target = db.getName().toLowerCase();
    const unused = names.every(entry => entry.name.toLowerCase() !== target);
    print(JSON.stringify(unused && db.getCollectionNames().length === 0));
  `,
  );
  requireThat(empty === true, "对话库恢复只允许全新库名，请换一个未使用的名称。");
}

async function checkMongoArchive(path, expected) {
  const archive = await attempt("无法读取对话备份，请换用完整备份。", () => hashFile(path));
  requireThat(
    archive.size > 0 && isDeepStrictEqual(archive, expected),
    "对话备份损坏，请换用完整备份。",
  );
}

export async function prepareMongoRestore(folder, mongo) {
  if (!mongo && !configured()) return;
  requireThat(mongo, "该备份不含对话库，请核对编号和恢复配置。");
  const client = docker(folder);
  const source = database("OPS_MONGO_DATABASE");
  const target = database("OPS_RESTORE_MONGO_DATABASE");
  requireThat(source === mongo.source, "对话备份来源与配置不一致，请核对库名。");
  requireThat(source.toLowerCase() !== target.toLowerCase(), "对话恢复库名必须与源库不同。");
  validateCollections(mongo.collections);
  const path = archivePath(folder);
  await checkMongoArchive(path, mongo.archive);
  await assertEmpty(client, target);
  return async () => {
    await checkMongoArchive(path, mongo.archive);
    await assertEmpty(client, target);
    const command = [
      "mongorestore",
      "--host=127.0.0.1",
      "--archive",
      "--quiet",
      "--stopOnError",
      "--maintainInsertionOrder",
      "--nsInclude=" + source + ".*",
      "--nsFrom=" + source + ".*",
      "--nsTo=" + target + ".*",
    ];
    await transfer(client, path, command, true);
    const restored = await inspect(client, target, summarize);
    requireThat(
      isDeepStrictEqual(restored, mongo.collections),
      "恢复后的对话库内容不一致，请保留现场。",
    );
  };
}
