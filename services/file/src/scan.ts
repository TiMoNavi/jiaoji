/** 病毒扫描：clamd 的 INSTREAM 协议。扫不了就当没通过。 */
import { AppError } from "@jiaoji/server";
import { connect } from "node:net";

export type Scanner = (bytes: Buffer) => Promise<void>;

const unavailable = () => new AppError("internal", "病毒扫描服务暂时不可用，请稍后再试");

export function clamavScanner(host: string, port = 3310, timeoutMs = 60_000): Scanner {
  return async (bytes) => {
    const reply = await new Promise<string>((resolve, reject) => {
      const socket = connect({ host, port });
      const chunks: Buffer[] = [];
      socket.setTimeout(timeoutMs, () => socket.destroy(new Error("超时")));
      socket.on("error", () => reject(unavailable()));
      socket.on("data", (chunk) => chunks.push(chunk));
      socket.on("close", () => resolve(Buffer.concat(chunks).toString("utf8")));
      socket.on("connect", () => {
        socket.write("zINSTREAM\0");
        for (let offset = 0; offset < bytes.length; offset += 65_536) {
          const chunk = bytes.subarray(offset, offset + 65_536);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(chunk.length);
          socket.write(length);
          socket.write(chunk);
        }
        socket.end(Buffer.alloc(4));
      });
    });
    const answer = reply.replaceAll("\0", "").trim();
    if (answer.endsWith(" FOUND")) throw new AppError("validation_failed", "文件没有通过安全扫描");
    if (answer !== "stream: OK") throw unavailable();
  };
}
