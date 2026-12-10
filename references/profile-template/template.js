(() => {
  const data = window.profileData;
  const byId = (id) => document.getElementById(id);
  const main = byId("main-content");
  const assetSource = (source) => window.profileAssets?.[source] ?? source;
  const sectionIcons = {
    opening: "globe", about: "user", social: "globe", strengths: "strengths",
    experience: "briefcase", cases: "layers", "study-entrepreneurship": "study",
    "featured-project": "layers", products: "store", collaboration: "handshake",
    contact: "mail", life: "heart",
  };

  function element(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const child of children) {
      if (child !== undefined && child !== null && child !== false) node.append(child);
    }
    return node;
  }

  function limitedText(tag, className, text) {
    const node = element(tag, className, text);
    node.title = text;
    return node;
  }

  function photo(media, className) {
    if (!media?.src) return null;
    const image = element("img", className);
    image.src = assetSource(media.src);
    image.alt = media.alt ?? "";
    image.loading = "lazy";
    image.decoding = "async";
    return image;
  }

  function fitPhoto(image, media) {
    if (media.position) image.style.objectPosition = media.position;
    if (media.fit === "cover" || media.fit === "contain") {
      image.style.objectFit = media.fit;
      return;
    }
    const observer = new ResizeObserver(updateFit);
    function updateFit() {
      if (!image.naturalWidth || !image.clientWidth || !image.clientHeight) return;
      const source = image.naturalWidth / image.naturalHeight;
      const frame = image.clientWidth / image.clientHeight;
      image.style.objectFit = Math.min(source / frame, frame / source) >= 0.62 ? "cover" : "contain";
    }
    image.addEventListener("load", updateFit, { once: true });
    image.addEventListener("error", () => observer.disconnect(), { once: true });
    observer.observe(image);
  }

  function icon(name) {
    const markup = window.profileIcons?.[name];
    if (!markup) return null;
    const template = document.createElement("template");
    template.innerHTML = markup;
    return template.content.firstElementChild;
  }

  function link(href, className, ...children) {
    const anchor = element("a", className, ...children);
    anchor.href = href;
    return anchor;
  }

  function heading(title, subtitle, iconName) {
    return element("div", "section-heading",
      element("h2", "heading-with-icon", icon(iconName), element("span", "", title)),
      subtitle && element("p", "section-subtitle", subtitle),
    );
  }

  function section(id, title, subtitle, content, className = "") {
    const node = element("section", "section " + className, heading(title, subtitle, sectionIcons[id]), content);
    node.id = id;
    node.querySelector("h2").id = id + "-heading";
    node.setAttribute("aria-labelledby", id + "-heading");
    return node;
  }

  function coverMesh() {
    const canvas = element("canvas", "cover-mesh");
    canvas.width = 840;
    canvas.height = 492;
    canvas.setAttribute("aria-hidden", "true");
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.scale(2, 2);

    const points = [[147, 66], [256, 63], [277, 139], [245, 201], [150, 206], [133, 148]];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let frame = 0;

    function draw(time) {
      const phase = time / 1800;
      const x = 210 + Math.sin(phase) * 3;
      const y = 123 + Math.cos(phase) * 3;
      context.clearRect(0, 0, 420, 246);
      points.forEach(([baseX, baseY], index) => {
        const endX = baseX + 7 * Math.sin(phase + index * 1.9);
        const endY = baseY + 6 * Math.cos(phase + index * 1.1);
        context.strokeStyle = "rgba(117, 42, 248, .28)";
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(endX, endY);
        context.stroke();
        context.fillStyle = "#782cff";
        context.beginPath();
        context.arc(endX, endY, 2.25, 0, Math.PI * 2);
        context.fill();
      });
      context.save();
      context.fillStyle = "#782cff";
      context.shadowColor = "rgba(131, 55, 255, .55)";
      context.shadowBlur = 18;
      context.beginPath();
      context.arc(x, y, 4.25, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }

    function update() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (reducedMotion.matches) {
        draw(0);
      } else if (visible && !document.hidden) {
        frame = requestAnimationFrame((time) => {
          draw(time);
          update();
        });
      }
    }

    draw(0);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(canvas);
    reducedMotion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return canvas;
  }

  function cover(profile) {
    const node = element("section", "cover",
      profile.mesh && coverMesh(),
      element("div", "cover-copy",
        element("h1", "visually-hidden", data.name),
        element("p", "greeting", profile.greeting),
        element("p", "cover-intro", profile.introduction),
        profile.motto && element("p", "cover-motto", profile.motto),
      ),
    );
    node.id = "cover";
    return node;
  }

  function opening(profile) {
    const shortcuts = (profile.shortcuts ?? []).filter(({ id }) => hasSection(id));
    const navigation = shortcuts.length && element("nav", "shortcut-grid",
      ...shortcuts.map(({ id, title, note, icon: iconName }) => link("#" + id, "shortcut",
        icon(iconName ?? sectionIcons[id]), limitedText("strong", "shortcut-title", title),
        note && limitedText("small", "shortcut-note", note),
      )),
    );
    if (navigation) navigation.setAttribute("aria-label", "快捷入口");
    return section("opening", profile.title, null,
      element("div", "",
        profile.updated && element("p", "opening-updated", profile.updated),
        (profile.greeting || profile.introduction) && element("div", "opening-copy",
          profile.greeting && element("p", "", profile.greeting),
          profile.introduction && element("p", "", profile.introduction),
        ),
        navigation || null,
      ),
    );
  }

  function facts(entries, className) {
    return element("dl", className,
      ...entries.map(([label, value]) => element("div", "",
        element("dt", "", label), element("dd", "", value),
      )),
    );
  }

  function about(profile) {
    const image = photo(profile.portrait, "portrait");
    const bio = element("div", "bio",
      profile.bioTitle && element("h3", "bio-title", profile.bioTitle),
      profile.facts?.length ? facts(profile.facts, "bio-facts") : null,
    );
    if (profile.bioTitle) bio.firstElementChild.id = "bio-intro";
    if (profile.current) {
      const { title, role, paragraphs = [] } = profile.current;
      const current = element("div", "current-work",
        element("h3", "", title),
        role && element("p", "role", role),
        ...paragraphs.map((paragraph) => element("p", "", paragraph)),
      );
      current.id = "current-work";
      bio.append(current);
    }
    if (profile.tags?.length) {
      bio.append(element("ul", "tags", ...profile.tags.map((tag) => element("li", "", tag))));
    }
    return section("about", profile.title, profile.subtitle,
      element("div", "",
        element("div", image ? "bio-layout has-portrait" : "bio-layout", image, bio),
        profile.motto && element("blockquote", "about-motto", element("strong", "", "Motto"), profile.motto),
      ),
    );
  }

  function previews(id, profile) {
    const list = element("ul", "preview-grid " + id + "-grid",
      ...(profile.items ?? []).map((item) => {
        const title = limitedText("h3", "preview-title", item.title);
        const note = item.note && limitedText("p", "preview-note", item.note);
        const image = photo(item.image, "preview-image");
        if (image && id === "cases") fitPhoto(image, item.image);
        const content = id === "social" ? [title, image, note] : [image, title, note];
        const body = item.href
          ? link(item.href, "preview-body preview-link", ...content)
          : element("div", "preview-body", ...content);
        image?.addEventListener("error", () => image.remove(), { once: true });
        return element("li", "preview-item", body);
      }),
    );
    return section(id, profile.title, profile.subtitle, list);
  }

  function products(profile) {
    const items = profile.items ?? [];
    const featured = items.find((item) => item.featured);
    function renderItem(item, featured = false) {
      const image = photo(item.image, "product-image");
      if (image && item.image.position) image.style.objectPosition = item.image.position;
      const media = image && element("div", "product-media", image);
      const title = element("h3", "product-title", item.href ? link(item.href, "", item.title) : item.title);
      if (!featured) title.title = item.title;
      const copy = element("div", "product-copy",
        item.note && limitedText("p", "product-note", item.note),
        item.description && limitedText("p", "product-description", item.description),
      );
      const entry = element(featured ? "article" : "li", featured ? "product-item featured-product" : "product-item",
        title, media, copy,
      );
      image?.addEventListener("error", () => media.remove(), { once: true });
      return entry;
    }
    const others = items.filter((item) => item !== featured);
    const body = element("div", "product-list",
      featured && renderItem(featured, true),
      others.length > 0 && element("ul", "preview-grid products-grid", ...others.map((item) => renderItem(item))),
    );
    return section("products", profile.title, profile.subtitle, body);
  }

  function motif(colors) {
    const mark = element("span", "mosaic", ...colors.map((color) => {
      const square = element("i", "");
      square.style.backgroundColor = color;
      return square;
    }));
    mark.setAttribute("aria-hidden", "true");
    return mark;
  }

  function strengths(profile) {
    const colors = profile.motifColors ?? [];
    const result = element("div", "strengths-result",
      colors.length ? motif(colors) : null,
      element("div", "",
        element("h3", "", profile.resultTitle),
        profile.resultSubtitle && element("p", "", profile.resultSubtitle),
      ),
      colors.length ? motif(colors) : null,
    );
    const list = element("ol", "strengths-list",
      ...(profile.items ?? []).map(({ title, name, tagline, description }) =>
        element("li", "strength",
          element("h4", "", name && element("span", "", name), title),
          tagline && element("p", "strength-tagline", tagline),
          description && element("p", "", description),
        ),
      ),
    );
    const notes = [profile.note].flat().filter(Boolean);
    return section("strengths", profile.title, profile.subtitle,
      element("div", "", result, list, notes.length > 0 && element("div", "strengths-note",
        ...notes.map((note) => element("p", "", note)),
      )),
    );
  }

  function experience(profile) {
    const list = element("ol", "timeline",
      ...(profile.entries ?? []).map((entry) => experienceEntry(entry, "li", "timeline-node")),
    );
    return section("experience", profile.title, profile.subtitle, list);
  }

  function experienceEntry(entry, tag, className) {
    const date = entry.period && element("time", "", entry.period);
    if (date && entry.start) date.dateTime = entry.start;
    const details = entry.details ?? [];
    const resources = entry.resources && element("span", "timeline-resources",
      element("strong", "", "核心资源"), entry.resources,
    );
    const copy = element("div", "timeline-copy",
      (date || entry.location) && element("p", "timeline-meta",
        date, entry.location && (date ? " · " : "") + entry.location,
      ),
      element("h3", "", entry.organization),
      (entry.role || (!details.length && resources)) && element("p", "role",
        entry.role, !details.length && resources,
      ),
      details.length ? element("ul", "timeline-details",
        ...details.map((detail, index) => {
          const parts = [detail].flat().map((part) =>
            typeof part === "string" ? part : element("strong", "", part.emphasis),
          );
          return element("li", "", ...parts, index === details.length - 1 && resources);
        }),
      ) : null,
    );
    const image = photo(entry.image, "timeline-image");
    if (image && entry.image.position) image.style.objectPosition = entry.image.position;
    const media = image && element("div", "timeline-media", image);
    const node = element(tag, className,
      element("div", "timeline-entry", copy, media),
    );
    image?.addEventListener("error", () => media.remove(), { once: true });
    return node;
  }

  function studyEntrepreneurship(profile) {
    return section("study-entrepreneurship", profile.title, profile.subtitle,
      experienceEntry(profile, "article", "study-entry"),
    );
  }

  function featuredProject(profile) {
    const image = photo(profile.image, "project-media");
    const copy = element("div", "project-copy",
      profile.lead && element("p", "project-lead", profile.lead.replace(/\n/g, " ")),
      element("h3", "", profile.name),
      profile.role && element("p", "project-role", profile.role),
      profile.description && element("p", "project-description", profile.description),
      profile.stats?.length ? facts(profile.stats, "project-stats") : null,
      profile.href && link(profile.href, "text-link icon-link", profile.linkTitle ?? "查看项目", icon("arrow")),
    );
    return section("featured-project", profile.title, profile.subtitle,
      element("article", image ? "project has-image" : "project", copy, image),
    );
  }

  function collaboration(profile) {
    return section("collaboration", profile.title, profile.subtitle,
      interestList(profile.items ?? []),
    );
  }

  function interestList(items) {
    return element("ul", "interest-list", ...items.map(({ title, note, description, icon: iconName }) =>
      element("li", "",
        element("h3", "item-with-icon", icon(iconName), limitedText("span", "interest-title", title)),
        note && limitedText("p", "role", note),
        description && limitedText("p", "interest-description", description),
      ),
    ));
  }

  function contact(profile) {
    const avatars = (profile.avatars ?? []).filter(({ image }) => image?.src);
    const codes = (profile.qrCodes ?? []).filter(({ image }) => image?.src);
    const links = (profile.links ?? []).filter(({ href }) => href);
    let avatarId = profile.avatarId ?? "";
    const enabledCodes = codes.map(({ enabled }) => enabled !== false);
    const enabledLinks = links.map(({ enabled }) => enabled !== false);
    const portrait = element("div", "contact-portrait");
    const headline = element("h3", "contact-headline", profile.headline);
    const intro = element("div", "contact-intro",
      element("div", "",
        profile.topics?.length ? element("p", "contact-topics", profile.topics.join(" · ")) : null,
        profile.headline && headline,
        profile.description && element("p", "", profile.description),
      ),
      portrait,
    );
    const qrList = element("ul", "qr-list");
    const linkList = element("ul", "contact-links");

    function updateCodeVisibility() {
      qrList.hidden = !qrList.children.length;
      headline.textContent = qrList.hidden && profile.headlineWithoutCodes ? profile.headlineWithoutCodes : profile.headline;
    }

    function qrItem({ title, image: qr }) {
      const image = photo(qr, "qr-image");
      const button = element("button", "qr-button", image);
      button.type = "button";
      button.title = "查看 " + title + " 二维码";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-haspopup", "dialog");
      button.addEventListener("click", () => {
        byId("qr-preview-title").textContent = title;
        const preview = byId("qr-preview-image");
        preview.src = image.src;
        preview.alt = image.alt;
        byId("qr-preview").showModal();
      });
      const item = element("li", "", element("span", "qr-label", title), button);
      image.addEventListener("error", () => {
        if (item.parentNode !== qrList) return;
        item.remove();
        updateCodeVisibility();
      }, { once: true });
      return item;
    }

    function updateContact() {
      const image = avatars.find(({ id }) => id === avatarId)?.image;
      const avatar = photo(image, "");
      portrait.replaceChildren(...(avatar ? [avatar] : []));
      portrait.hidden = !image;
      intro.classList.toggle("has-avatar", Boolean(image));
      avatar?.addEventListener("error", () => {
        if (avatar.parentElement !== portrait) return;
        portrait.hidden = true;
        intro.classList.remove("has-avatar");
      }, { once: true });
      qrList.replaceChildren(...codes.filter((_, index) => enabledCodes[index]).map(qrItem));
      linkList.replaceChildren(...links.flatMap(({ title, href }, index) => enabledLinks[index] ? [
        element("li", "", link(href, "text-link", title)),
      ] : []));
      linkList.hidden = !linkList.children.length;
      updateCodeVisibility();
    }

    const headingNode = heading(profile.title, profile.subtitle, sectionIcons.contact);
    headingNode.querySelector("h2").id = "contact-heading";
    const card = element("div", "contact-card", headingNode, element("div", "contact-card-body", intro, qrList));
    const node = element("section", "section", card, linkList);
    node.id = "contact";
    node.setAttribute("aria-labelledby", "contact-heading");
    if (profile.previewSettings) {
      const dialog = byId("contact-settings");
      const options = byId("contact-options");

      function option(type, title, checked, onChange, group) {
        const input = element("input", "");
        input.type = type;
        if (group) input.name = group;
        input.checked = checked;
        input.addEventListener("change", () => {
          onChange(input.checked);
          updateContact();
        });
        return element("label", "option", input, title);
      }

      if (avatars.length) {
        options.append(element("fieldset", "", element("legend", "", "头像"),
          ...[{ id: "", title: "无头像" }, ...avatars].map(({ id, title }) =>
            option("radio", title, avatarId === id, () => { avatarId = id; }, "avatar"),
          ),
        ));
      }
      for (const [title, candidates, enabled] of [["二维码", codes, enabledCodes], ["联系方式", links, enabledLinks]]) {
        if (!candidates.length) continue;
        options.append(element("fieldset", "", element("legend", "", title),
          ...candidates.map((candidate, index) =>
            option("checkbox", candidate.title, enabled[index], (checked) => { enabled[index] = checked; }),
          ),
        ));
      }
      if (options.children.length) {
        const button = element("button", "settings-button", icon("options"), "联系展示选项");
        button.type = "button";
        button.setAttribute("aria-haspopup", "dialog");
        button.addEventListener("click", () => dialog.showModal());
        headingNode.append(button);
      }
    }
    updateContact();
    return node;
  }

  function life(profile) {
    const photos = (profile.photos ?? []).filter(({ src }) => src);
    const interests = profile.interests ?? [];
    const gallery = photos.length ? element("div", "life-gallery",
      ...photos.map((item) => {
        const image = photo(item, "");
        if (item.fit === "contain") image.style.objectFit = "contain";
        if (item.position) image.style.objectPosition = item.position;
        const longCaption = item.caption && ([...item.caption].length > 24 || item.caption.includes("\n"));
        const figure = element("figure", longCaption ? "long-caption" : "",
          image, item.caption && element("figcaption", "", item.caption),
        );
        image.addEventListener("error", () => figure.remove(), { once: true });
        return figure;
      }),
    ) : null;
    const list = interests.length ? interestList(interests) : null;
    return section("life", profile.title, profile.subtitle, element("div", "life-content", gallery, list));
  }

  const sections = [
    ["opening", opening], ["about", about], ["social", (profile) => previews("social", profile)],
    ["strengths", strengths], ["experience", experience], ["cases", (profile) => previews("cases", profile)],
    ["studyEntrepreneurship", studyEntrepreneurship], ["featuredProject", featuredProject], ["products", products],
    ["collaboration", collaboration], ["contact", contact], ["life", life],
  ];

  function hasSection(key) {
    const profile = data[key];
    if (!profile) return false;
    if (["social", "cases", "products", "collaboration"].includes(key)) return Boolean(profile.items?.length);
    if (key === "experience") return Boolean(profile.entries?.length);
    if (key === "life") return Boolean(profile.photos?.some(({ src }) => src) || profile.interests?.length);
    return true;
  }

  const rendered = sections.filter(([key]) => hasSection(key)).map(([key, render]) => render(data[key]));
  const contents = byId("contents");
  const menu = new Map();
  document.title = data.name + " · 个人说明书";
  byId("site-name").textContent = data.name;
  byId("close-settings").append(icon("close") ?? "×");
  byId("close-qr").append(icon("close") ?? "×");
  byId("site-name").title = data.name;
  byId("top-contact").hidden = !data.contact;
  byId("top-experience").hidden = !hasSection("experience");
  if (data.logo?.src) {
    const logo = byId("site-logo");
    logo.addEventListener("load", () => { logo.hidden = false; }, { once: true });
    logo.src = assetSource(data.logo.src);
  }
  main.append(cover(data.cover), ...rendered);
  for (const node of rendered) {
    const heading = node.querySelector("h2").textContent;
    const anchor = link("#" + node.id, "", node.id === "opening" ? "个人说明书首页" : heading);
    contents.append(anchor);
    menu.set(node.id, anchor);
    if (node.id === "about") {
      for (const target of node.querySelectorAll("#bio-intro, #current-work h3")) {
        const id = target.id || target.parentElement.id;
        contents.append(link("#" + id, "rail-subsection", target.textContent));
      }
    }
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      for (const anchor of menu.values()) anchor.removeAttribute("aria-current");
      menu.get(entry.target.id)?.setAttribute("aria-current", "location");
    }
  }, { rootMargin: "-18% 0px -55%" });
  for (const node of rendered) observer.observe(node);
  const sidebar = byId("sidebar");
  let zoom = 1;
  function positionSidebar() {
    const scrollTop = window.scrollY / zoom;
    const top = Math.max(64, 400 - scrollTop);
    sidebar.style.top = top + "px";
    sidebar.style.maxHeight = Math.max(0, window.innerHeight / zoom - top) + "px";
  }

  function fitCanvas() {
    zoom = Math.min(1, document.documentElement.clientWidth / 1440);
    document.body.style.zoom = String(zoom);
    byId("contact-settings").style.zoom = String(1 / zoom);
    byId("qr-preview").style.zoom = String(1 / zoom);
    positionSidebar();
  }
  fitCanvas();
  window.addEventListener("resize", fitCanvas, { passive: true });
  window.addEventListener("scroll", positionSidebar, { passive: true });

  // Local file previews may render their fragment target after the browser's initial jump.
  const initialTarget = byId(location.hash.slice(1));
  if (initialTarget) initialTarget.scrollIntoView();
})();
