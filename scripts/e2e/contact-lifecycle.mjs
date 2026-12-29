import { sampleImage } from "./contact-fixture.mjs";
import { browser, register, step, assert, until } from "./http.mjs";
import { runProfileContacts } from "./profile-contacts.mjs";

export async function exchangeContacts(alice, bob) {
  // core 经内部接口写进联系方式服务
  await bob.request("/api/me/contacts", {
    method: "POST",
    expect: 201,
    body: { kind: "wechat_id", value: "e2e_bob_wx", label: "", audience: "connected" },
  });
  const sent = await alice.request("/api/contacts/requests", {
    method: "POST",
    expect: 201,
    body: { target_id: bob.id, message: "想认识一下" },
  });
  await bob.request(`/api/contacts/requests/${sent.data.id}`, {
    method: "PATCH",
    expect: 200,
    body: { decision: "accepted" },
  });
  const inbox = await alice.request("/api/contacts/inbox", { expect: 200 });
  assert(
    inbox.data.contacts[0]?.channels[0]?.value === "e2e_bob_wx",
    "同意后应该看到对方的联系方式",
  );
  step("联系方式服务：添加、发请求、同意、查看（认人和同场来自 core）");

  const bobAccount = await bob.request("/api/account/me", { expect: 200 });
  const path = `/api/profiles/${bobAccount.data.handle}`;
  for (const suffix of ["", "/page"]) {
    const page = await alice.request(path + suffix, { expect: 404 });
    assert(!JSON.stringify(page.data).includes("e2e_bob_wx"), "未发布的主页带出了联系方式");
  }
  step("同意交换后可在收件箱读联系方式，未发布的主页仍然关闭");
  await runProfileContacts({ register, guest: { request: browser() }, step });
}

async function contactRecords(actor, sqlOf) {
  const [counts] = await sqlOf("contact")`select
    (select count(*) from contact.contact_channels where user_id = ${actor.id})::int as channels,
    (select count(*) from contact.contact_qr_codes where user_id = ${actor.id})::int as pictures,
    (select count(*) from contact.contact_access_log where viewer_id = ${actor.id}
       or owner_id = ${actor.id})::int as reads,
    (select count(*) from contact.contact_grants where target_id = ${actor.id}
       or requester_id = ${actor.id})::int as grants`;
  return counts;
}

export async function verifyErasure(bob, sqlOf) {
  await bob.request("/api/me/contact-qrs/wechat?audience=connected", {
    method: "PUT",
    body: sampleImage(51),
    expect: 200,
  });
  const before = await contactRecords(bob, sqlOf);
  assert(before.pictures > 0 && before.reads > 0, "注销前缺少图片或访问记录");
  await bob.request("/api/account/me", { method: "DELETE", expect: 202 });
  await bob.request("/api/account/me", { expect: 401 });
  await until("注销删除清掉联系方式", async () => {
    const contacts = await contactRecords(bob, sqlOf);
    const [events] = await sqlOf("signup")`select
      count(*)::int as members from signup.event_members where user_id = ${bob.id}`;
    const [accounts] = await sqlOf("identity")`select
      count(*)::int as logins from identity.identities where user_id = ${bob.id}`;
    const row = { ...contacts, ...events, ...accounts };
    if (Object.values(row).some((count) => count !== 0)) throw new Error(JSON.stringify(row));
    return true;
  });
  step("注销后账号、入场、文字、图片、好友关系和访问记录全部清除");
}
