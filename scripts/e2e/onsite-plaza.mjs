import { send } from "./registration-client.mjs";
import { verify } from "./onsite-client.mjs";

function settings({ host, path }, settings) {
  return send(host, path, "PATCH", 200, { settings });
}

async function commentsOnly(room) {
  const { leader, admin, path } = room;
  const root = path + "/posts";
  await settings(room, { plaza: { posting: "organizer" } });
  await send(leader, root, "POST", 403, { body: "仅供成员自测" });
  // 发图权限应先于对象存储检查，拒绝时无需传图片。
  await send(leader, path + "/images?w=1&h=1", "POST", 403);
  const notice = await send(admin, root, "POST", 201, {
    kind: "announcement",
    body: "请到服务台领材料",
  });
  const announcements = await send(leader, root + "?kind=announcement");
  verify(
    announcements.items.length === 1 && announcements.items[0].id === notice.id,
    "公告筛选不是本场唯一公告",
  );
  const url = root + "/" + notice.id;
  const comment = await send(leader, url + "/comments", "POST", 201, { body: "收到" });
  await send(leader, url + "/like", "POST");
  const readback = await send(leader, url);
  verify(
    readback.comment_count === 1 && readback.liked && readback.like_count === 1,
    "限制发帖后无法评论、点赞",
  );
  const { items } = await send(admin, url + "/comments");
  verify(items.length === 1 && items[0].id === comment.id, "评论未向主办方显示");
}

async function visibility(room, post) {
  const { leader, path } = room;
  const root = path + "/posts";
  const url = root + "/" + post;
  await send(leader, path + "/photos");
  await settings(room, { album: { enabled: false } });
  await send(leader, path + "/photos", "GET", 404);
  await send(leader, root);
  await settings(room, { album: { enabled: true }, plaza: { enabled: false } });
  await send(leader, path + "/photos", "GET", 404);
  await send(leader, root, "GET", 404);
  await send(leader, url + "/comments", "GET", 404);
  await send(leader, url + "/comments", "POST", 404, { body: "迟到留言" });
  await settings(room, { plaza: { enabled: true, posting: "members" } });
  await send(leader, path + "/photos");
  verify((await send(leader, url)).id === post, "重新开放后原有帖子丢失");
}

export async function verifyPlaza(room) {
  const { leader, path } = room;
  const root = path + "/posts";
  await send(leader, root, "POST", 403, { kind: "announcement", body: "临时通知" });
  const one = await send(leader, root, "POST", 201, { kind: "post", body: "纸桥材料推荐" });
  await commentsOnly(room);
  await visibility(room, one.id);
  const two = await send(leader, root, "POST", 201, { kind: "post", body: "东厅剪纸记录" });
  return { one: one.id, two: two.id };
}
