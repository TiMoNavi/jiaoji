// 在预览前用产品的解析器拦下只在测试里才成立的数据。
import {
  EventPeople,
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
console.info("9 份示例符合接口格式");
