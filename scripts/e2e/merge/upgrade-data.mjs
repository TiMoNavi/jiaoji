import assert from "node:assert/strict";
import { rows, sql } from "../enrollment-upgrade-data.mjs";

// 所有标识和字节都是专供空库核对的占位数据。没有真实登录、投递、文件或模型调用。
const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const organizer = id(1);
const attendee = id(2);
const peer = id(3);
const room = id(4);
const admission = id(5);
const peerAdmission = id(6);
const pending = id(7);
const claimed = id(8);
const otherRoom = id(9);
const material = id(10);
const conversation = id(11);
const post = id(12);
const activity = id(13);
const application = id(14);
const grant = id(15);

export const upgradePeople = { organizer, attendee, peer };

const accounts = [
  sql`INSERT INTO identity.users(id,handle,display_name) VALUES
    (${organizer},'demo_mint','虚构薄荷'), (${attendee},'demo_pear','虚构青梨'), (${peer},'demo_oak','虚构青栎')`,
  sql`INSERT INTO identity.identities(user_id,provider,subject,verified_at)
    VALUES (${attendee},'mock','demo-subject',now())`,
  sql`INSERT INTO identity.consents(user_id,purpose,policy_version,granted_at)
    VALUES (${attendee},'demo','v1',now())`,
  sql`INSERT INTO identity.handle_redirects(handle,user_id,expires_at)
    VALUES ('demo_prior',${attendee},'2037-03-20')`,
  sql`INSERT INTO identity.identity_flows(token_hash,payload,expires_at)
    VALUES ('fixture-flow','{}','2001-01-01')`,
  sql`INSERT INTO identity.identity_rate_limits(key,count,expires_at)
    VALUES ('fixture-limit',2,'2001-01-01')`,
  sql`INSERT INTO identity.identity_sessions(token_hash,user_id,expires_at)
    VALUES ('fixture-session',${attendee},'2001-01-01')`,
  sql`INSERT INTO identity.user_avatars(user_id,content_type,bytes,material_id)
    VALUES (${attendee},'image/png',decode('00ffee','hex'),${material})`,
  sql`INSERT INTO onboarding.onboarding_profiles(user_id,data,completed_at)
    VALUES (${attendee},'{"interests":["纸艺","制图"]}',now())`,
];

const events = [
  sql`INSERT INTO event.issued_invite_codes(code) VALUES ('B3Q7MT'), ('B3Q7MV')`,
  sql`INSERT INTO event.events
    (id,status,invite_code,join_policy,info,created_by,roster_change,roster_change_until,latest_join)
    VALUES (${room},'published','B3Q7MT','roster','{"title":"纸桥工作坊","capacity":8}',${organizer},
      ${id(16)},'2037-03-20',${id(17)}),
      (${otherRoom},'published','B3Q7MV','approval','{"title":"旧版制图交流会"}',${organizer},NULL,NULL,NULL)`,
  sql`INSERT INTO event.join_checks(token,event_id,until) VALUES (${id(17)},${room},'2037-03-20')`,
  sql`INSERT INTO event.event_profiles(event_id,version,profile)
    VALUES (${room},1,'{"title":"纸桥工作坊"}')`,
  sql`INSERT INTO event.event_chat_edits(conversation_id,event_id,user_id,state)
    VALUES (${conversation},${room},${organizer},'{"draft":true}')`,
  sql`INSERT INTO event.event_posts(id,event_id,author_id,body,pinned)
    VALUES (${post},${room},${organizer},'请带上纸张。',true)`,
  sql`INSERT INTO event.event_post_comments(post_id,author_id,body) VALUES (${post},${attendee},'收到')`,
  sql`INSERT INTO event.event_post_images
    (event_id,uploader_id,post_id,position,content_type,width,height,storage_key)
    VALUES (${room},${organizer},${post},0,'image/png',10,16,'demo/post')`,
  sql`INSERT INTO event.event_post_likes(post_id,user_id) VALUES (${post},${attendee})`,
  sql`INSERT INTO event.event_post_reports(event_id,target_id,reporter_id,request_id,reason)
    VALUES (${room},${post},${peer},${id(18)},'advertising')`,
  sql`INSERT INTO signup.event_members(event_id,user_id,role,state,joined_at,duties,admission_id) VALUES
    (${room},${organizer},'organizer','active',now(),'{}',${id(19)}),
    (${room},${attendee},'member','active',now(),'{}',${admission}),
    (${room},${peer},'member','active',now(),'{guest}',${peerAdmission}),
    (${otherRoom},${attendee},'member','pending',NULL,'{}',${id(20)})`,
];

// 第一行已入场且职责被撤掉，只缺认领回执。已认领、跨场占位、未曾占位的行均不得得到标记。
const roster = [
  sql`INSERT INTO roster.rosters(event_id,methods,created_by)
    VALUES (${room},'["student","student_code"]',${organizer})`,
  sql`INSERT INTO roster.entries
    (id,event_id,identity_key,student_id,class_name,duties,prefill,status,claimed_by,claimed_at) VALUES
    (${pending},${room},'s:D1','D1','纸桥甲班','["judge"]','{"name":"虚构青梨"}','unclaimed',NULL,NULL),
    (${claimed},${room},'s:D2','D2','纸桥乙班','["guest"]','{"name":"虚构青栎"}','claimed',${peer},now()),
    (${id(21)},${room},'s:D3','D3',NULL,'[]','{}','unclaimed',NULL,NULL),
    (${id(22)},${room},'s:D4','D4',NULL,'[]','{}','unclaimed',NULL,NULL)`,
  sql`INSERT INTO roster.claim_reservations(entry_id,event_id,user_id,expires_at) VALUES
    (${pending},${room},${attendee},'2001-01-01'), (${claimed},${room},${peer},'2037-03-20'),
    (${id(21)},${otherRoom},${attendee},'2037-03-20')`,
  sql`INSERT INTO roster.access_log(event_id,actor_id,action) VALUES (${room},${organizer},'import')`,
  sql`INSERT INTO roster.roster_totals(event_id,total,claimed) VALUES (${room},4,1)`,
  sql`INSERT INTO roster.student_applications(id,event_id,entry_id,user_id)
    VALUES (${application},${room},${pending},${attendee})`,
  sql`INSERT INTO roster.registration_clearances(entry_id,event_id,user_id,method,application_id)
    VALUES (${pending},${room},${attendee},'student',${application})`,
  sql`INSERT INTO roster.registration_forms(event_id,version,enabled,questions)
    VALUES (${room},2,true,'[{"id":"q1","title":"带哪种纸？","required":true}]')`,
  sql`INSERT INTO roster.registration_answers(event_id,user_id,version,answers,submission_id)
    VALUES (${room},${attendee},2,'{"q1":"折纸"}',${id(23)})`,
  sql`INSERT INTO roster.registration_checks(token,event_id,until) VALUES (${id(24)},${room},'2037-03-20')`,
];

const activities = [
  sql`INSERT INTO activity.activities(id,event_id,kind,kind_version,title,config,state)
    VALUES (${activity},${room},'team',1,'纸桥组队','{"limit":4}','{"teams":[]}')`,
  sql`INSERT INTO activity.activity_actions(activity_id,actor_id,action,input,request_id)
    VALUES (${activity},${attendee},'join','{}',${id(25)})`,
  sql`INSERT INTO activity.activity_feedback(event_id,user_id,admission_id,version,opinion,topic)
    VALUES (${room},${attendee},${admission},1,'again','people')`,
  sql`INSERT INTO activity.content_reports
    (event_id,activity_id,target_id,target_kind,reason,reporter_id,request_id)
    VALUES (${room},${activity},${id(26)},'team','advertising',${peer},${id(27)})`,
  sql`INSERT INTO activity.feedback_totals(event_id,again,people) VALUES (${room},1,1)`,
  sql`INSERT INTO notify.notifications
    (source_id,event_id,kind,target_id,version,occurred_at,recipient_id)
    VALUES ('demo-post',${room},'announcement',${post},1,now(),${attendee})`,
  sql`INSERT INTO notify.delivery_queue
    (source_id,event_id,kind,target_id,version,occurred_at,recipient_ids,retry_at)
    VALUES ('demo-queue',${room},'announcement',${post},2,now(),ARRAY[${peer}::uuid],'2037-03-20')`,
];

const files = [
  sql`INSERT INTO file.files(scope,slot,event_id,uploader_id,name,size,storage_key,admission_id)
    VALUES (${activity},${id(28)},${room},${attendee},'演示.png',3,'demo/paper',${admission})`,
  sql`INSERT INTO file.profile_media(user_id,material_id,purpose)
    VALUES (${attendee},${material},'avatar')`,
  sql`INSERT INTO material.materials(id,user_id,kind,status,title,mime,size_bytes,sha256,storage_key)
    VALUES (${material},${attendee},'photo','ready','演示图','image/png',3,decode('ff00ee','hex'),'demo/paper')`,
  sql`INSERT INTO material.media(material_id,variants,width,height,caption)
    VALUES (${material},'{"demo":"paper"}',2,3,'虚构图片')`,
  sql`INSERT INTO material.material_chunks(material_id,seq,locator,text)
    VALUES (${material},1,'{"page":1}','纸桥')`,
  sql`INSERT INTO material.material_redactions(material_id,placeholder,kind,value_ciphertext)
    VALUES (${material},'demo-mask','email',decode('00ffee','hex'))`,
  sql`INSERT INTO material.link_snapshots(url_norm,http_status,content_hash,og)
    VALUES ('https://paper.invalid/',200,decode('ee00ff','hex'),'{"title":"纸桥"}')`,
];

const profiles = [
  sql`INSERT INTO profile.builder_sessions(user_id,event_id,cards)
    VALUES (${attendee},${room},'[{"kind":"intro"}]')`,
  sql`INSERT INTO profile.facts(id,user_id,role,block_type,text,source_kind,status,rev)
    VALUES ('f_ABCD2345',${attendee},'headline','text','我喜欢纸艺','user_edit','confirmed',1)`,
  sql`INSERT INTO profile.fact_revisions(fact_id,rev,text,actor)
    VALUES ('f_ABCD2345',1,'我喜欢纸艺','user')`,
  sql`INSERT INTO profile.layouts(user_id,scope,rev,template,theme,tree,actor)
    VALUES (${attendee},'global',1,'paper','{}','[]','user')`,
  sql`INSERT INTO profile.profile_heads(user_id,scope,draft_layout_rev,published_pub_no)
    VALUES (${attendee},'global',1,1)`,
  sql`INSERT INTO profile.profile_snapshots(user_id,data)
    VALUES (${attendee},'{"headline":"我喜欢纸艺"}')`,
  sql`INSERT INTO profile.publications(user_id,scope,pub_no,layout_rev,fact_revs,page_data,public_page)
    VALUES (${attendee},'global',1,1,'{"f_ABCD2345":1}','{"headline":"我喜欢纸艺"}',true)`,
];

const contacts = [
  sql`INSERT INTO contact.contact_channels(id,user_id,kind,value_ciphertext,audience)
    VALUES (${id(29)},${attendee},'email',decode('00ffee','hex'),'connected')`,
  sql`INSERT INTO contact.contact_qr_codes(user_id,kind,bytes,encrypted,audience) VALUES
    (${attendee},'wechat',decode('000011','hex'),false,NULL),
    (${attendee},'social',decode('ff2222','hex'),true,'connected')`,
  sql`INSERT INTO contact.contact_grants
    (id,requester_id,target_id,event_id,message,via,status,decided_at,requester_admission_id,target_admission_id)
    VALUES (${grant},${peer},${attendee},${room},'一起做纸桥','profile','accepted',now(),${peerAdmission},${admission})`,
  sql`INSERT INTO contact.contact_access_log(viewer_id,owner_id,channel_id,context)
    VALUES (${peer},${attendee},${id(29)},'profile')`,
  sql`INSERT INTO contact.introduction_totals(event_id,sent,accepted) VALUES (${room},1,1)`,
];

const matching = [
  sql`INSERT INTO match.needs(event_id,user_id,admission_id,request_id,text,visibility)
    VALUES (${room},${attendee},${admission},${id(30)},'想找会做纸桥的同伴','members')`,
  sql`INSERT INTO match.need_totals(event_id,total) VALUES (${room},1)`,
  sql`INSERT INTO match.match_picks
    (recommendation_id,event_id,viewer_id,target_id,viewer_admission_id,target_admission_id,
      surface,phase_version,direction_key,snapshot,created_at)
    VALUES (${id(31)},${room},${peer},${attendee},${peerAdmission},${admission},
      'discover',1,repeat('a',64),'{"version":1}',now())`,
  sql`INSERT INTO match.meeting_feedback(event_id,user_id,admission_id,grant_id,recommended,answer)
    VALUES (${room},${attendee},${admission},${grant},true,'helpful')`,
  sql`INSERT INTO match.sharing_feedback(event_id,user_id,admission_id,willingness,saved)
    VALUES (${room},${attendee},${admission},'yes',true)`,
  sql`INSERT INTO match.feedback_totals(event_id,sections) VALUES (${room},'{"demo":1}')`,
  sql`INSERT INTO match.model_calls(call_id,event_id,user_id,prompt,completion,created_at)
    VALUES (${id(32)},${room},${attendee},0,0,now())`,
];

const conversations = [
  sql`INSERT INTO agent.conversations(id,user_id,module,event_id,title)
    VALUES (${conversation},${organizer},'event',${room},'纸桥工作坊')`,
  sql`INSERT INTO agent.messages(conversation_id,seq,role,content,attachments)
    VALUES (${conversation},1,'user','给纸桥工坊写一份草稿',ARRAY[${material}::uuid])`,
  sql`INSERT INTO agent.agent_runs(run_id,conversation_id,model,status)
    VALUES (${id(33)},${conversation},'fixture','failed')`,
  sql`INSERT INTO agent.tool_calls(run_id,seq,tool,ok)
    VALUES (${id(33)},1,'fixture',false)`,
  sql`INSERT INTO agent.runtime_agents(ref,agent_id,fingerprint,updated_at)
    VALUES ('demo-agent','demo-id','demo-fingerprint',now())`,
  sql`INSERT INTO assistant.assistants
    (event_id,preset,name,instructions,capabilities,enabled,version,updated_at)
    VALUES (${room},'demo','纸桥小助手','演示数据','{}',false,1,now())`,
  sql`INSERT INTO assistant.capability_calls
    (assistant,event_id,conversation_id,capability,tool,outcome,duration_ms,created_at)
    VALUES ('demo',${room},${conversation},'demo','demo','disabled',0,now())`,
  sql`INSERT INTO shared.outbox(topic,key,payload)
    VALUES ('demo','demo-event','{"value":9007199254740993}')`,
  sql`INSERT INTO shared.processed_events(consumer,event_id) VALUES ('demo','demo-event')`,
];

export async function seedBeforeMerge(db) {
  const groups = [
    accounts,
    events,
    roster,
    activities,
    files,
    profiles,
    contacts,
    matching,
    conversations,
  ];
  await db.transaction(async (tx) => {
    for (const statement of groups.flat()) await tx.execute(statement);
  });
}

export async function verifyRecovery(db) {
  const markers = await rows(
    db,
    sql`
    SELECT e.id, e.event_id, e.legacy_admission_user_id AS applicant, m.state,
      cardinality(m.duties) AS duties
    FROM roster.entries e LEFT JOIN signup.event_members m
      ON m.event_id = e.event_id AND m.user_id = e.legacy_admission_user_id
    WHERE e.legacy_admission_user_id IS NOT NULL
  `,
  );
  const [item] = markers;
  assert.ok(
    markers.length === 1 &&
      item.id === pending &&
      item.event_id === room &&
      item.applicant === attendee &&
      item.state === "active" &&
      item.duties === 0,
    "旧名单回执没有只保留原申请人，或恢复了已撤掉的职责",
  );
}
