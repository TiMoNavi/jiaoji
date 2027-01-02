import { useState } from "react";
import { creationCard } from "@jiaoji/schema";
import { CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import {
  entryLabels,
  pickTemplate,
  questionChoices,
  selected,
  templateGroup,
  type Fields,
  type Form,
} from "./model";
import { parseInvitees } from "./roster";
import { TimeFields } from "./time";

export function Title({ form, edit }: Fields) {
  const template = selected(form)!;
  return (
    <label className="ce-field">
      <b>
        <PropIcon name="pencil" />
        活动叫什么
      </b>
      <input
        className="ce-input"
        value={form.title}
        maxLength={40}
        placeholder={"例如：" + creationCard(template).example}
        onChange={(e) => edit({ title: e.target.value })}
      />
    </label>
  );
}

export function Place({ form, edit }: Fields) {
  return (
    <section className="ce-field">
      <label htmlFor="ce-location">
        <PropIcon name="map" />
        在哪里
      </label>
      <input
        className="ce-input"
        id="ce-location"
        value={form.location}
        maxLength={80}
        placeholder="地点或会议链接"
        onChange={(e) => edit({ location: e.target.value })}
      />
      <div className="ce-chips">
        <button
          type="button"
          aria-pressed={form.location === "线上"}
          onClick={() => edit({ location: "线上" })}
        >
          线上
        </button>
        <button
          type="button"
          aria-pressed={form.location === "地点待定"}
          onClick={() => edit({ location: "地点待定" })}
        >
          还没定
        </button>
      </div>
    </section>
  );
}

const capacities = ["", "20", "50", "100"];
function CapacityChips({ form, edit }: Fields) {
  const [custom, typing] = useState(!capacities.includes(form.capacity));
  return (
    <div className="ce-chips">
      {capacities.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={form.capacity === value}
          onClick={() => {
            typing(false);
            edit({ capacity: value, wait: !form.capacity || form.wait });
          }}
        >
          {value || "不限"}
        </button>
      ))}
      <input
        className="ce-input ce-count"
        type="text"
        inputMode="numeric"
        aria-label="自己填人数"
        placeholder="自己填"
        maxLength={8}
        value={custom ? form.capacity : ""}
        onChange={(e) => {
          typing(true);
          edit({ capacity: e.target.value, wait: !form.capacity || form.wait });
        }}
      />
    </div>
  );
}

export function Capacity({ form, edit }: Fields) {
  const valid = /^[0-9]+$/.test(form.capacity) && +form.capacity > 0 && +form.capacity <= 5000;
  const rosterOnly = form.join === "roster";
  return (
    <section className="ce-field">
      <h3>
        <PropIcon name="team" />
        {rosterOnly ? "普通报名人数上限" : "最多多少人"}
      </h3>
      {rosterOnly && <p className="ce-muted">名单不受人数限制。改回普通报名后才会用到这个上限。</p>}
      <CapacityChips form={form} edit={edit} />
      {form.capacity && !valid && (
        <p className="ce-problem" role="alert">
          人数请填 1 到 5000 的整数。
        </p>
      )}
      {valid && !rosterOnly && (
        <label className="ce-check">
          <input
            type="checkbox"
            checked={form.wait}
            onChange={(e) => edit({ wait: e.target.checked })}
          />
          满了可以排候补
        </label>
      )}
    </section>
  );
}

export function Questions({ form, edit }: Fields) {
  if (form.join !== "approval") return null;
  const chosen = form.questions;
  function toggle(id: string) {
    edit({ questions: chosen.includes(id) ? chosen.filter((key) => key !== id) : [...chosen, id] });
  }
  return (
    <section className="ce-field">
      <h3>
        <PropIcon name="form" />
        报名时问什么 <small>选填，选中的题须回答</small>
      </h3>
      <div className="ce-chips">
        {questionChoices.map((q) => (
          <button
            type="button"
            key={q.id}
            aria-pressed={chosen.includes(q.id)}
            onClick={() => toggle(q.id)}
          >
            {q.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function RosterCount({ rows }: { rows: ReturnType<typeof parseInvitees>["rows"] }) {
  return rows.length ? (
    <p className="ce-muted" role="status">
      共 {rows.length} 人。
      {rows.some((person) => person.student) && "用学号申请的人，需要你核对后确认。"}
    </p>
  ) : null;
}

function RosterConsent({ form, edit, valid }: Fields & { valid: boolean }) {
  const missing = form.step === 3 && valid && !form.informed;
  return (
    <>
      <label className="ce-check">
        <input
          type="checkbox"
          checked={form.informed}
          aria-invalid={missing}
          aria-describedby={missing ? "ce-consent-error" : undefined}
          onChange={(e) => edit({ informed: e.target.checked })}
        />
        我已告知名单上的人，信息只用于这场活动
      </label>
      {missing && (
        <p id="ce-consent-error" className="ce-problem" role="alert">
          请先告知名单上的人，再勾选确认。
        </p>
      )}
      <p className="ce-muted">名单仅在本标签页暂存，发布时导入，不会交给 AI。</p>
    </>
  );
}

export function Roster({ form, edit }: Fields) {
  if (form.join !== "roster") return null;
  const { rows, error, invalidLine } = parseInvitees(form.roster);
  const invalid = !!error && (form.step === 3 || !!form.roster);
  return (
    <section className="ce-field">
      <label htmlFor="ce-roster">
        <PropIcon name="card" />
        粘贴名单 <small>每行一个人，姓名后加手机号或学号</small>
      </label>
      <textarea
        id="ce-roster"
        data-invalid-line={invalidLine}
        aria-invalid={invalid}
        aria-describedby={invalid ? "ce-roster-error" : undefined}
        spellCheck={false}
        autoComplete="off"
        className="ce-input"
        rows={3}
        placeholder={"林禾 学号 2027001\n乔岚 学号 2027002"}
        value={form.roster}
        onChange={(e) => edit({ roster: e.target.value, informed: false })}
      />
      {invalid && (
        <p id="ce-roster-error" role="alert" className="ce-problem">
          {error}
        </p>
      )}
      <RosterCount rows={rows} />
      <RosterConsent form={form} edit={edit} valid={!error} />
    </section>
  );
}

export function Variants({ form, edit }: Fields) {
  const group = templateGroup(form)!;
  if (group.templates.length < 2) return null;
  return (
    <section className="ce-field">
      <h3>
        <PropIcon name="cube" />
        更接近哪一种
      </h3>
      <div className="ce-chips">
        {group.templates.map((template) => (
          <button
            type="button"
            key={template.id}
            aria-pressed={form.template === template.id}
            onClick={() => edit(pickTemplate(template, form))}
          >
            {creationCard(template).variant ?? template.name}
          </button>
        ))}
      </div>
    </section>
  );
}

export function Entry({ form, edit }: Fields) {
  if (!creationCard(selected(form)!).competition) return null;
  return (
    <section className="ce-field">
      <h3>
        <PropIcon name="trophy" />
        怎么参赛
      </h3>
      <div className="ce-chips">
        {(Object.keys(entryLabels) as Form["entry"][]).map((entry) => (
          <button
            type="button"
            key={entry}
            aria-pressed={form.entry === entry}
            onClick={() => edit({ entry })}
          >
            {entryLabels[entry]}
          </button>
        ))}
      </div>
    </section>
  );
}

export function Description({ form, edit }: Fields) {
  return (
    <label className="ce-field">
      <b>
        <PropIcon name="book" />
        介绍一下 <small>选填</small>
      </b>
      <textarea
        className="ce-input"
        value={form.description}
        maxLength={2000}
        rows={3}
        placeholder="来了能做什么、要带什么"
        onChange={(e) => edit({ description: e.target.value })}
      />
    </label>
  );
}

function roughTip(rough: Form["rough"]) {
  if (!rough?.length) return "已经按你那句话填好了。";
  const names = rough.map((item) => (item === "time" ? "时间" : "人数")).join("和");
  return names + "是按你说的大概填的，点一下就能改。";
}

export function Details(props: Fields) {
  return (
    <>
      {props.form.assisted && (
        <CloudState className="ce-tip" compact pose="cheer">
          {roughTip(props.form.rough)}没提到的地方空着，你接着补就行。
        </CloudState>
      )}
      <div className="ce-sections ce-details">
        <div className="ce-fields sky-card">
          <Title {...props} />
          <TimeFields {...props} />
          <Place {...props} />
        </div>
        <div className="ce-fields sky-card">
          <Capacity {...props} />
          <Variants {...props} />
          <Entry {...props} />
          <Questions {...props} />
          <Roster {...props} />
          <Description {...props} />
        </div>
      </div>
    </>
  );
}
