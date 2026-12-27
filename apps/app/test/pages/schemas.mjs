// 在预览前用产品的解析器拦下只在测试里才成立的数据。
import {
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
console.info("14 份示例符合接口格式");
