import { EventPeople, PublicEvent } from "@jiaoji/schema";
import { eventFor } from "./events.mjs";
import { profileFor } from "./profiles.mjs";
import { sample } from "./entrance-fixture.mjs";

export const memberOnlyName = "折纸小满";
export const invitationPath = (test) => "/api/invites/" + test.event.visitor.code;

function person(display_name, handle, has_profile = true, role = "member") {
  return { display_name, handle, has_profile, role, joined_at: "2031-09-15T07:30:00.000Z" };
}

function names() {
  const guests = [person("河岸创客社", "makers-club", true, "organizer")];
  for (const kind of ["rich", "simple", "long"]) {
    const { owner } = profileFor(kind);
    guests.push(person(owner.displayName, owner.handle));
  }
  const first = ["林", "叶", "何", "余", "孟", "宁", "乔"];
  const last = ["小桥", "听雨", "知夏", "远帆"];
  first.forEach((surname, i) =>
    last.forEach((name, j) => {
      guests.push(person(surname + name, "river-" + i + "-" + j));
    }),
  );
  return guests;
}

function detailed(event, people_visibility) {
  const info = {
    ...event.info,
    highlights: [
      { title: "开放工作台", text: "和伙伴一起调试传感器，试一试不同的外壳。" },
      { title: "原型试用", text: "把作品交给第一次见到它的人，听听使用感受。" },
    ],
    agenda: [
      { time: "09:00", title: "组队交流与选题" },
      { time: "12:00", title: "原型搭建与联调" },
      { time: "15:00", title: "作品路演" },
    ],
    notes: ["请带好自己的电脑和充电器。", "使用工具前，先听现场工作人员讲解。"],
  };
  return PublicEvent.parse({ ...event, info, people_visibility });
}

export async function guestsCase(visibility = "public") {
  const event = await eventFor(2);
  event.visitor = detailed(event.visitor, visibility);
  event.member = detailed(event.member, visibility);
  const test = sample(event);
  const path = invitationPath(test) + "/people";
  const items = names();
  const summary = test.member["/api/events"].joined[0];
  const total = summary.member_count;
  if (visibility === "public")
    test.guest[path] = EventPeople.parse({ visibility, visible: true, total, items });
  if (visibility !== "organizer") {
    const members = [...items, person(memberOnlyName, "fold-april", false)];
    summary.member_count = members.length - 1;
    test.member[path] = EventPeople.parse({
      visibility,
      visible: true,
      total: summary.member_count,
      items: members,
    });
  }
  const profile = profileFor("simple");
  test.guest["/api/profiles/" + profile.owner.handle + "/page"] = { profile, viewer: "anyone" };
  return test;
}
