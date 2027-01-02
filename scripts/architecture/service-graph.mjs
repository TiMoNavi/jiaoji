/** 有向边只计一次。调用图和同组模块导入图使用同一套环检查。 */
export function graph(edges) {
  const map = new Map();
  for (const [from, to] of edges) {
    if (!map.has(from)) map.set(from, new Set());
    map.get(from).add(to);
  }
  return map;
}

export function cycles(edges) {
  const seen = new Set(),
    path = [],
    result = [];
  const links = graph(edges);
  function visit(node) {
    const index = path.indexOf(node);
    if (index !== -1) {
      result.push([...path.slice(index), node]);
      return;
    }
    if (seen.has(node)) return;
    seen.add(node);
    path.push(node);
    for (const target of links.get(node) ?? []) visit(target);
    path.pop();
  }
  for (const node of links.keys()) visit(node);
  return result;
}

export function graphStats(names, edges) {
  const adjacency = graph(edges);
  const reach = (to, from, seen = new Set()) => {
    if (seen.has(from)) return false;
    seen.add(from);
    const next = adjacency.get(from);
    return !!next && (next.has(to) || [...next].some((n) => reach(to, n, seen)));
  };
  const mutual = edges.filter(([a, b]) => a < b && adjacency.get(b)?.has(a));
  return {
    nodes: names.length,
    edges: edges.length,
    mutual: mutual.length,
    cyclic: names.filter((n) => reach(n, n)).length,
  };
}

export function directions(names, edges) {
  const errors = [];
  for (const [from, to] of edges) {
    const a = names.indexOf(from),
      b = names.indexOf(to);
    if (a < 0 || b < 0) errors.push("未登记进程 " + from + " → " + to);
    else if (a <= b) errors.push((a === b ? "同组网络调用 " : "反向调用 ") + from + " → " + to);
  }
  for (const path of cycles(edges)) errors.push("循环调用 " + path.join(" → "));
  return errors;
}
