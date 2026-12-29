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
  return items.flatMap((item) => {
    const link = blockDefinition(item.kind).home.followLink;
    return item.open && link && item.links[link.slot] === sourceId
      ? [{ item, label: link.label }]
      : [];
  });
}
