const info = {
  title: "河岸手作节",
  subtitle: "把春天折进纸里",
  keywords: ["纸艺", "社群", "展览"],
  description: "沿河而行，在桥下的市集遇见新的朋友。带上你的好奇心，和我们一起搭一座纸桥。",
  starts_at: "2031-03-16T01:00:00Z",
  ends_at: "2031-03-16T08:00:00Z",
  location: "江畔工坊 · 二层",
  organizer_name: "纸桥社",
  capacity: 180,
  fee: "免费",
  highlights: [],
  agenda: [],
  notes: [],
};

const invitation = {
  id: "riverside",
  info,
  code: "RVR632",
  url: "https://example.invalid/e/RVR632",
};
const drawing = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200">',
  '<rect width="800" height="1200" fill="#3e3b70"/>',
  '<circle cx="420" cy="70" r="320" fill="#f0b46c"/>',
  '<path fill="#e66550" d="M40 80h140v800H40z"/></svg>',
].join("");

export const samples = [
  invitation,
  {
    id: "low",
    info: {
      ...info,
      title: "夜读",
      description: "",
      organizer_name: "",
      keywords: [],
      fee: "",
      capacity: null,
      subtitle: "",
      location: "",
      starts_at: null,
      ends_at: null,
    },
    url: null,
    code: null,
  },
  {
    ...invitation,
    id: "full",
    info: {
      ...info,
      title: "社区 AI 设计与创意共创周末松 · 一条河的二十四种未来",
      subtitle: "社区与技术 · 从真实观察到第一场露天路演",
      description: info.description.repeat(6),
      keywords: ["人工智能", "日常观察", "社区志愿者", "城市漫步"],
      ends_at: "2031-03-18T09:30:00Z",
      fee: "每人五十元 含两份材料",
    },
    preview: "data:image/svg+xml;base64," + Buffer.from(drawing).toString("base64"),
  },
];
