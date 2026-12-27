import { step, assert, until } from "./http.mjs";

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
    inbox.data,
  );
  step("联系方式服务：添加、发请求、同意、查看（认人和同场来自 core）");

  const bobAccount = await bob.request("/api/account/me", { expect: 200 });
  const path = `/api/profiles/${bobAccount.data.handle}`;
  for (const suffix of ["", "/page"]) {
    const page = await alice.request(path + suffix, { expect: 404 });
    assert(!JSON.stringify(page.data).includes("e2e_bob_wx"), "未发布的主页带出了联系方式");
  }
  step("同意交换后可在收件箱读联系方式，未发布的主页仍然关闭");
}

export async function verifyErasure(bob, sqlOf) {
  await bob.request("/api/account/me", { method: "DELETE", expect: 202 });
  await bob.request("/api/account/me", { expect: 401 });
  await until("注销删除清掉联系方式", async () => {
    const [contacts] = await sqlOf("contact")`select
      (select count(*) from contact.contact_channels where user_id = ${bob.id})::int as channels,
      (select count(*) from contact.contact_grants where target_id = ${bob.id}
         or requester_id = ${bob.id})::int as grants`;
    const [events] = await sqlOf("signup")`select
      count(*)::int as members from signup.event_members where user_id = ${bob.id}`;
    const [accounts] = await sqlOf("identity")`select
      count(*)::int as logins from identity.identities where user_id = ${bob.id}`;
    const row = { ...contacts, ...events, ...accounts };
    if (row.channels || row.grants || row.members || row.logins)
      throw new Error(JSON.stringify(row));
    return true;
  });
  step("注销：事件经 Redis 投递，账号、联系方式等服务各删各的");
}
/** 联系方式服务挂掉：主页照常打开，只有联系方式相关的接口报暂时不可用 */
