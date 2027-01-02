// 在预览前用产品的解析器拦下只在测试里才成立的数据。
import assert from "node:assert/strict";
import {
  ContactCodeSettings,
  ProfileContactSection,
  EventPeople,
  ContentReportPage,
  EventAssistants,
  PhaseSchedule,
  ActivityPresetStatus,
  EventMember,
  PublicEvent,
  MyHome,
  MyEvents,
  OwnedEvent,
  ProfileData,
  PublicProfile,
} from "@jiaoji/schema";
import { examples, me, owned, invite, members } from "./fixtures.mjs";

const data = examples();
PublicEvent.parse(invite);
OwnedEvent.parse(owned);
MyHome.parse(me);
MyEvents.parse(data["/events"]);
PublicProfile.parse(data["/profiles/shiori"]);
const codes = ContactCodeSettings.parse(data["/me/contact-qrs/settings"]);
assert.equal(codes.user_id, data["/account/me"].id);
const panel = ProfileContactSection.parse(data["/profiles/shiori/contacts"]);
assert.equal(panel.viewer_id, codes.user_id);
assert.equal(panel.peer_id, data["/profiles/shiori"].id);
assert.equal(panel.event_id, data["/events"].joined[0].id);
assert.equal(panel.pub_no, data["/profiles/shiori/page"].profile.meta.publishedNo);
EventPeople.parse(data["/invites/MAP234/people"]);
ProfileData.parse(data["/profiles/shiori/page"].profile);
ProfileData.parse(data["/me/profile/draft"].profile);
EventMember.array().parse(members);
const root = "/events/" + owned.id;
ContentReportPage.parse(data[root + "/content-reports"]);
ContentReportPage.parse(data[root + "/activities/content-reports"]);
EventAssistants.parse(data["/assistants/events/" + owned.id]);
PhaseSchedule.parse(data[root + "/phases"]);
ActivityPresetStatus.parse(data[root + "/setup"]);
console.info("16 份示例符合接口格式");
