import { blockDefinition, type ActivityResource, type ActivityView } from "@jiaoji/schema";

export function sourcesFor(items: ActivityView[], resource: ActivityResource) {
  return items.filter((item) => blockDefinition(item.kind).provides.includes(resource));
}

export function connectedTo(
  items: ActivityView[],
  activity: ActivityView,
  resource: ActivityResource,
) {
  const def = blockDefinition(activity.kind);
  return sourcesFor(items, resource).find(
    (item) =>
      item.open &&
      Object.entries(def.needs).some(
        ([key, type]) => type === resource && item.id === activity.links[key],
      ),
  );
}

export function nextLinks(items: ActivityView[], sourceId: string) {
  const links = items.flatMap((item) => {
    const link = blockDefinition(item.kind).home.followLink;
    return item.open && link && item.links[link.slot] === sourceId
      ? [{ item, label: link.label }]
      : [];
  });
  if (links.length < 2) return links;
  return links.map(({ item, label }, index) => {
    const same = links.filter((row) => row.item.title === item.title).length > 1;
    const title = same ? item.title + " " + (index + 1) : item.title;
    return { item, label: title + " · " + label };
  });
}
