import type { EntryView } from "@jiaoji/schema";
import type { Action } from "../../teams/actions";

type Props = { entry: EntryView; eventId: string; activityId: string; act: Action; busy: boolean };

export function Contributions({ entry }: Props) {
  const contributions = entry.contributions?.flatMap(({ user_id, description }) => {
    const person = entry.members.find((item) => item.user_id === user_id);
    return person ? [{ ...person, description }] : [];
  });
  if (!contributions?.length) return null;
  return (
    <section className="ac-copy">
      <h4>谁做了什么</h4>
      {contributions.map((person) => (
        <p key={person.user_id}>
          {person.display_name} · {person.description}
        </p>
      ))}
    </section>
  );
}
