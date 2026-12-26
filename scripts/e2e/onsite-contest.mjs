import { randomUUID } from "node:crypto";
import { changeMember, member } from "./registration-client.mjs";
import { act, create, verify, view } from "./onsite-client.mjs";

const ballot = (entry_id) => ({ entry_id, on: true });

async function scoring({ leader, voter, staff }, { one, two }, board, [art, func]) {
  const marks = (entry_id, design, test) => ({
    entry_id,
    scores: { [art.id]: design, [func.id]: test },
  });
  const score = marks(one, 5, 3);
  verify(
    (await view(staff, board)).is_judge && (await view(leader, board)).is_judge,
    "指定评委无评分入口",
  );
  await act(voter, board, "score", score, 403);
  await act(leader, board, "score", score, 403);
  await act(leader, board, "vote", ballot(one), 403);
  await act(staff, board, "score", { entry_id: one, scores: { [art.id]: 5 } }, 422);
  await act(staff, board, "score", marks(one, 7, 3), 422);
  await act(staff, board, "score", score);
  await act(leader, board, "score", marks(two, 4, 2));
  verify((await view(voter, board)).results === null, "公布前普通观众读到了汇总");
}

function ranking({ results }, { one, two }, votes) {
  const top = results.find((row) => row.entry_id === one);
  const next = results.find((row) => row.entry_id === two);
  verify(results.length === 2 && top?.rank === 1 && next?.rank === 2, "公布的名次或项目数量不符");
  verify(
    top.score === 8 && next.score === 6 && top.judged_by === 1 && next.judged_by === 1,
    "评分汇总不符",
  );
  verify(top.votes === votes && next.votes === 0, "有效票与本次入场资格不符");
}

async function countVotes(room, projects, board) {
  const { voter, host, staff } = room;
  const vote = ballot(projects.one);
  await act(voter, board, "vote", vote);
  await act(voter, board, "vote", vote);
  await act(voter, board, "vote", ballot(projects.two), 409);
  ranking(await view(host, board), projects, 1);
  await changeMember(room, voter, "remove");
  await member(room, voter, "removed");
  await act(voter, board, "vote", vote, 404);
  ranking(await view(host, board), projects, 0);
  await act(staff, board, "vote", vote);
  ranking(await view(host, board), projects, 1);
}

async function announce(room, projects, board) {
  const { staff, leader, admin } = room;
  await act(leader, board, "publish", {}, 403);
  const posted = await act(admin, board, "publish", {});
  verify(posted.published_at, "管理员未能公布比赛结果");
  ranking(await view(leader, board), projects, 1);
  await act(staff, board, "vote", ballot(projects.two), 409);
  await changeMember(room, staff, "remove");
  await member(room, staff, "removed");
  ranking(await view(leader, board), projects, 1);
  await changeMember(room, staff, "approve");
  await member(room, staff, "active");
  const returned = await view(staff, board);
  verify(
    !returned.is_judge && returned.published_at === posted.published_at,
    "重新入场恢复了旧评委身份或更改了发布时间",
  );
  ranking(returned, projects, 1);
}

export async function verifyContest(room, projects) {
  const criteria = [
    { id: randomUUID(), name: "创意", max: 6 },
    { id: randomUUID(), name: "演示", max: 4 },
  ];
  const judges = [room.leader.id, room.staff.id];
  const board = await create(room, "contest", {
    links: { entries: projects.board.id },
    config: { criteria, judges, tracks: [], audience_votes: 1, closes_at: null },
  });
  await scoring(room, projects, board, criteria);
  await countVotes(room, projects, board);
  await announce(room, projects, board);
  return board;
}
