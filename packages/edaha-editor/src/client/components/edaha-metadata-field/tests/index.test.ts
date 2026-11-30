// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import "..";
import type { EdahaMetadataField } from "..";
import type { MetadataSchema } from "@lvl99dotcom/edaha.md/generator/metadata";
import { resolveFields } from "@lvl99dotcom/edaha.md/generator/fields";
import { button, find, input, mount } from "../../../../shared/tests/helpers";

afterEach(() => document.body.replaceChildren());

/** A field for a schema and value, with its changes and blurs recorded */
const setup = async (
  path: string,
  schema: MetadataSchema,
  value?: unknown,
  properties: Partial<EdahaMetadataField> = {},
) => {
  const element = await mount<EdahaMetadataField>("edaha-metadata-field", {
    path,
    schema,
    value,
    ...properties,
  });
  const changes: { path: string; value: unknown }[] = [];
  const blurs: string[] = [];
  element.addEventListener("metadata-change", (event) =>
    changes.push((event as CustomEvent).detail),
  );
  element.addEventListener("metadata-blur", (event) =>
    blurs.push((event as CustomEvent).detail),
  );
  return { element, changes, blurs };
};

describe("edaha-metadata-field", () => {
  it("makes environment-backed values read-only while saved values stay editable", async () => {
    const schema: MetadataSchema = {
      type: "string",
      $edahaField: { text: true, env: "LABEL", envValue: "from-env" },
    };
    const { element } = await setup("label", schema, "from-env");
    expect(find<HTMLInputElement>(element, "input").readOnly).toBe(true);
    element.rawValue = "saved";
    await element.updateComplete;
    expect(find<HTMLInputElement>(element, "input").readOnly).toBe(false);
  });
  it("keeps list indices and hidden values when editing conditionally hidden items", async () => {
    const schema: MetadataSchema = {
      title: "Items",
      type: "array",
      items: {
        type: "object",
        $edahaField: { hideWhen: ["hidden", "=", true] },
        properties: {
          hidden: { type: "boolean", $edahaField: { checkbox: true } },
          name: { type: "string", $edahaField: { text: true } },
        },
      },
    };
    const raw = [
      { hidden: true, name: "A" },
      { hidden: false, name: "B" },
    ];
    const { values, hidden } = resolveFields(
      { items: schema },
      { items: raw },
      { preserveListIndices: true },
    );
    const { element, changes } = await setup("items", schema, values.items, {
      rawValue: raw,
      hiddenFields: hidden,
    });
    expect(element.querySelector("#meta-items-0-name")).toBeNull();
    expect(find<HTMLInputElement>(element, "#meta-items-1-name").value).toBe(
      "B",
    );
    button(element, "Add to Items").click();
    button(element, "Delete Items 2").click();
    expect(changes).toEqual([
      { path: "items", value: [...raw, undefined] },
      { path: "items", value: [raw[0]] },
    ]);
  });

  it("renders block Markdown and safe HTML in accessible notes across updates", async () => {
    const schema: MetadataSchema = {
      title: "**Details**",
      description: "First paragraph.\n\nSecond **paragraph**.\n\n- One\n- Two",
      $edahaField: {
        text: true,
        info: "<div><p>Safe <em>HTML</em></p><ul><li>Item</li></ul></div>",
      },
    };
    const { element, changes } = await setup("details", schema, "value");
    const field = find<HTMLInputElement>(element, "input");
    const description = find(element, "#meta-details-description");
    const info = find(element, "#meta-details-info");
    expect(description.querySelectorAll("p")).toHaveLength(2);
    expect(
      [...description.querySelectorAll("li")].map((item) => item.textContent),
    ).toEqual(["One", "Two"]);
    expect(find(info, "div p em").textContent).toBe("HTML");
    expect(find(info, "div ul li").textContent).toBe("Item");
    expect(field.getAttribute("aria-describedby")).toBe(
      "meta-details-description meta-details-info",
    );
    element.schema = {
      ...schema,
      description: "Updated\n\n1. First\n2. [bad](javascript:alert(1))",
      $edahaField: {
        text: true,
        info: '<div onclick="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">Unsafe</a></div>',
      },
    };
    await element.updateComplete;
    expect(find(element, "input")).toBe(field);
    expect(description.querySelectorAll("ol li")).toHaveLength(2);
    expect(info.querySelector("script, [onclick], a[href]")).toBeNull();
    input(field, "new value");
    expect(changes).toEqual([{ path: "details", value: "new value" }]);
  });

  it("renders field Markdown and safe HTML while preserving the input and its accessible notes on updates", async () => {
    const schema: MetadataSchema = {
      title: "**Site** <em>name</em>",
      description:
        "Read [help](https://example.com) and <strong>write</strong>",
      $edahaField: {
        text: true,
        info: "Use `words` and <small>numbers</small>",
      },
    };
    const { element, changes } = await setup("name", schema, "First", {
      problems: [{ path: "name", message: "is wrong", level: "error" }],
    });
    const field = find<HTMLInputElement>(element, "input");
    const label = find<HTMLLabelElement>(element, "label");
    expect(label.htmlFor).toBe(field.id);
    expect(find(label, "strong").textContent).toBe("Site");
    expect(find(label, "em").textContent).toBe("name");
    expect(find(element, "#meta-name-description a").getAttribute("href")).toBe(
      "https://example.com",
    );
    expect(find(element, "#meta-name-info code").textContent).toBe("words");
    expect(field.getAttribute("aria-describedby")).toBe(
      "meta-name-description meta-name-info meta-name-problems",
    );
    expect(find(element, "#meta-name-problems").textContent?.trim()).toBe(
      "Site name is wrong",
    );
    element.schema = { ...schema, description: "Updated **description**" };
    element.value = "Second";
    await element.updateComplete;
    expect(find(element, "input")).toBe(field);
    expect(field.value).toBe("Second");
    expect(find(element, "#meta-name-description strong").textContent).toBe(
      "description",
    );
    input(field, "Third");
    expect(changes).toEqual([{ path: "name", value: "Third" }]);
  });

  it("removes unsafe markup and URLs without allowing interactive labels", async () => {
    const { element } = await setup("unsafe", {
      title:
        '<a href="https://example.com">Name</a> <img src=x onerror="alert(1)">',
      description:
        '<script>alert(1)</script><svg onload="alert(1)"><a href="javascript:alert(1)">bad</a></svg>' +
        '<a href="jav&#x61;script:alert(1)" onclick="alert(1)">bad link</a> ' +
        '<a href="https://example.com" target="_blank" style="color:red">safe link</a>',
      $edahaField: {
        text: true,
        info: '<iframe src="https://example.com"></iframe><em onmouseover="alert(1)">safe</em>',
      },
    });
    expect(find(element, "label").textContent).toBe("Name ");
    expect(element.querySelector("label a")).toBeNull();
    expect(element.querySelector("script, svg, iframe, img")).toBeNull();
    expect(
      element.querySelector(
        "[onclick], [onload], [onmouseover], [style], [target]",
      ),
    ).toBeNull();
    const links = [
      ...element.querySelectorAll<HTMLAnchorElement>(".metadata-description a"),
    ];
    expect(links[0]?.hasAttribute("href")).toBe(false);
    expect(links[1]?.getAttribute("href")).toBe("https://example.com");
    expect(find(element, ".metadata-info em").textContent).toBe("safe");
  });

  it("renders nested group and list labels while naming their buttons and messages as plain text", async () => {
    const { element, changes } = await setup(
      "credit",
      {
        title: "**Credit**",
        type: "object",
        properties: {
          images: {
            title: "*Images*",
            type: "array",
            description: "Choose **images**",
            items: { type: "string", $edahaField: { text: true } },
          },
        },
      },
      { images: ["a"] },
      {
        problems: [
          { path: "credit/images", message: "is wrong", level: "error" },
        ],
      },
    );
    expect(find(element, "legend strong").textContent).toBe("Credit");
    expect(
      find(element, "#meta-credit-images-description strong").textContent,
    ).toBe("images");
    expect(
      find(element, 'label[for="meta-credit-images-0"] em').textContent,
    ).toBe("Images");
    expect(
      find(element, "#meta-credit-images-problems").textContent?.trim(),
    ).toBe("Images is wrong");
    button(element, "Delete Images 1").click();
    button(element, "Add to Images").click();
    expect(changes).toEqual([
      { path: "credit/images", value: [] },
      { path: "credit/images", value: ["a", undefined] },
    ]);
  });

  it("should show a labelled input with its description, information and problems above it", async () => {
    const { element, changes } = await setup(
      "rating",
      {
        title: "Rating",
        description: "Out of 10",
        type: "number",
        minimum: 0,
        maximum: 10,
        $edahaField: { info: "Whole numbers", number: { step: 1 } },
      },
      12,
      {
        required: true,
        problems: [
          { path: "rating", message: "must be at most 10", level: "error" },
          { path: "other", message: "is wrong", level: "error" },
        ],
      },
    );
    const field = find<HTMLInputElement>(element, "input");
    expect(field.type).toBe("number");
    expect(field.id).toBe("meta-rating");
    expect(field.value).toBe("12");
    expect(
      [...field.attributes]
        .filter(({ name }) => ["min", "max", "step"].includes(name))
        .map(({ name, value }) => `${name}=${value}`),
    ).toEqual(["min=0", "max=10", "step=1"]);
    expect(field.required).toBe(true);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toBe(
      "meta-rating-description meta-rating-info meta-rating-problems",
    );
    expect(find(element, 'label[for="meta-rating"]').textContent).toBe(
      "Rating *",
    );
    expect(find(element, "#meta-rating-description").textContent?.trim()).toBe(
      "Out of 10",
    );
    expect(find(element, "#meta-rating-info").textContent).toBe(
      "Whole numbers",
    );
    // Only its own problems show, above the input
    const problems = find(element, "#meta-rating-problems");
    expect(problems.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Rating must be at most 10",
    );
    expect(
      problems.compareDocumentPosition(field) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    input(field, "7");
    input(field, "");
    expect(changes).toEqual([
      { path: "rating", value: 7 },
      { path: "rating", value: undefined },
    ]);
  });

  it("should show text kinds as inputs of that type, and textareas", async () => {
    for (const kind of ["email", "url", "tel", "color", "date", "time"]) {
      const { element } = await setup("a", { $edahaField: { [kind]: true } });
      expect(find<HTMLInputElement>(element, "input").type, kind).toBe(kind);
      expect(
        find<HTMLInputElement>(element, "input").hasAttribute(
          "aria-describedby",
        ),
      ).toBe(false);
      element.remove();
    }
    const { element, changes } = await setup(
      "notes",
      { maxLength: 300, $edahaField: { textarea: { rows: 5 } } },
      "Hello",
    );
    const box = find<HTMLTextAreaElement>(element, "textarea");
    expect(box.rows).toBe(5);
    expect(box.maxLength).toBe(300);
    expect(box.value).toBe("Hello");
    input(box, "Bye");
    expect(changes).toEqual([{ path: "notes", value: "Bye" }]);
    // Without rows, three
    const { element: plain } = await setup("b", {
      $edahaField: { textarea: true },
    });
    expect(find<HTMLTextAreaElement>(plain, "textarea").rows).toBe(3);
  });

  it("should show checkboxes before their labels, with their notes below", async () => {
    const { element, changes } = await setup(
      "featured",
      {
        type: "boolean",
        description: "Shown first",
        $edahaField: { checkbox: true },
      },
      true,
    );
    const box = find<HTMLInputElement>(element, "input");
    expect(box.checked).toBe(true);
    // Before its label in the page, so on its left in left-to-right text (and its right in right-to-left text)
    const label = find<HTMLLabelElement>(element, "label");
    expect(label.htmlFor).toBe(box.id);
    expect(box.nextElementSibling).toBe(label);
    expect(box.parentElement?.className).toBe("metadata-check");
    expect(box.parentElement?.nextElementSibling?.textContent?.trim()).toBe(
      "Shown first",
    );
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    expect(changes).toEqual([{ path: "featured", value: false }]);
  });

  it("should save a checkbox's value when it is checked, and nothing when it isn't", async () => {
    const { element, changes } = await setup(
      "artwork",
      { type: "string", $edahaField: { checkbox: { value: "none" } } },
      "none",
    );
    const box = find<HTMLInputElement>(element, "input");
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    expect(changes).toEqual([
      { path: "artwork", value: undefined },
      { path: "artwork", value: "none" },
    ]);
  });

  it("should show colours, written as their value was", async () => {
    const { element, changes } = await setup(
      "linkcol",
      { type: "string", $edahaField: { color: true } },
      "0687F5",
    );
    const field = find<HTMLInputElement>(element, "input");
    expect(field.type).toBe("color");
    expect(field.value).toBe("#0687f5");
    input(field, "#051c2c");
    expect(changes).toEqual([{ path: "linkcol", value: "051c2c" }]);
  });

  it("should show selects as dropdowns or lists, choosing one or several", async () => {
    const choices = { enum: ["a", "b"], type: "string" };
    const { element, changes } = await setup(
      "letter",
      {
        ...choices,
        $edahaField: {
          select: { options: [{ value: "a", title: "A" }, { value: "b" }] },
        },
      },
      "b",
    );
    const select = find<HTMLSelectElement>(element, "select");
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      "—",
      "A",
      "b",
    ]);
    expect(select.value).toBe("b");
    expect(select.hasAttribute("size")).toBe(false);
    input(select, "a", "change");
    input(select, "", "change");
    expect(changes).toEqual([
      { path: "letter", value: "a" },
      { path: "letter", value: undefined },
    ]);

    const { element: list } = await setup("letter", {
      ...choices,
      $edahaField: { select: { list: true } },
    });
    expect(find<HTMLSelectElement>(list, "select").size).toBe(3);

    // A choice with an empty value is the "none" choice, in place of "—"
    const { element: named } = await setup("letter", {
      type: "string",
      $edahaField: {
        select: {
          list: true,
          options: [{ value: "", title: "None" }, { value: "a" }],
        },
      },
    });
    const namedSelect = find<HTMLSelectElement>(named, "select");
    expect([...namedSelect.options].map((o) => o.textContent?.trim())).toEqual([
      "None",
      "a",
    ]);
    expect(namedSelect.value).toBe("");
    expect(namedSelect.size).toBe(2);

    const several = await setup(
      "letters",
      {
        type: "array",
        items: { enum: [1, 2, 3] },
        $edahaField: { select: { multiple: true, list: true } },
      },
      [2],
    );
    const multiple = find<HTMLSelectElement>(several.element, "select");
    expect(multiple.multiple).toBe(true);
    expect(multiple.size).toBe(3);
    expect([...multiple.selectedOptions].map((o) => o.value)).toEqual(["2"]);
    multiple.options[0]!.selected = true;
    multiple.dispatchEvent(new Event("change"));
    expect(several.changes).toEqual([{ path: "letters", value: [1, 2] }]);
    const { element: none } = await setup("letters", {
      type: "array",
      items: { enum: [1] },
      $edahaField: { select: { multiple: true } },
    });
    expect([
      ...find<HTMLSelectElement>(none, "select").selectedOptions,
    ]).toEqual([]);
  });

  it("should mark selects with problems as invalid, and describe file fields by them", async () => {
    const problems = [
      { path: "a", message: "is wrong", level: "error" as const },
    ];
    const { element: select } = await setup(
      "a",
      { enum: ["x"], $edahaField: { select: true } },
      "y",
      { problems },
    );
    expect(find(select, "select").getAttribute("aria-invalid")).toBe("true");
    const { element: file } = await setup(
      "a",
      { $edahaField: { file: true } },
      undefined,
      { problems, chooseFile: vi.fn() },
    );
    // A file field's button is described by its problems
    expect(
      find(file, ".btn-choose-file").getAttribute("aria-describedby"),
    ).toContain("meta-a-problems");
  });

  it("should show radio buttons with their descriptions", async () => {
    const { element, changes } = await setup(
      "mood",
      {
        enum: ["calm", "loud"],
        $edahaField: {
          radio: {
            options: [
              { value: "calm", title: "Calm", description: "Quiet" },
              { value: "loud" },
            ],
          },
        },
      },
      "calm",
      { required: true },
    );
    expect(find(element, "legend").textContent).toBe("mood");
    const radios = [...element.querySelectorAll<HTMLInputElement>("input")];
    // Each radio button comes before its label's text
    expect(radios[0]!.parentElement?.firstElementChild).toBe(radios[0]);
    expect(radios.map((r) => [r.checked, r.required])).toEqual([
      [true, true],
      [false, true],
    ]);
    expect(radios[0]!.getAttribute("aria-describedby")).toBe("meta-mood-0");
    expect(find(element, "#meta-mood-0").textContent).toBe("Quiet");
    expect(radios[1]!.hasAttribute("aria-describedby")).toBe(false);
    radios[1]!.dispatchEvent(new Event("change"));
    expect(changes).toEqual([{ path: "mood", value: "loud" }]);
  });

  it("should show and clear the current file, without a file input", async () => {
    const { element, changes } = await setup(
      "featured",
      {
        title: "Featured",
        $edahaField: { file: { accept: "image/*" } },
      },
      "old.png",
      {
        chooseFile: vi.fn(),
        fileUrl: (name: string) => `/files/news/hi/${name}`,
        required: true,
      },
    );
    expect(find(element, ".metadata-file a").getAttribute("href")).toBe(
      "/files/news/hi/old.png",
    );
    expect(element.querySelector('input[type="file"]')).toBeNull();
    // The button is named by its own text, not the field's label
    const choose = find<HTMLButtonElement>(element, "button.btn-choose-file");
    expect(choose.id).toBe("meta-featured");
    expect(find<HTMLLabelElement>(element, "label").htmlFor).toBe("");
    button(element, "Clear Featured").click();
    expect(changes).toEqual([{ path: "featured", value: undefined }]);

    // Names without a URL aren't linked
    const { element: unlinked } = await setup(
      "featured",
      { $edahaField: { file: true } },
      "x.png",
    );
    expect(unlinked.querySelector(".metadata-file a")).toBeNull();
    const { element: empty } = await setup("featured", {
      $edahaField: { file: true },
    });
    expect(empty.querySelector(".metadata-file")).toBeNull();
  });

  it("should set a file field to a chosen existing file, of the kind it accepts", async () => {
    const chooseFile = vi
      .fn()
      .mockResolvedValueOnce({
        url: "/news/a/hero.png",
        name: "hero.png",
        kind: "image",
      })
      .mockResolvedValueOnce(undefined);
    const { element, changes } = await setup(
      "featured",
      { title: "Featured", $edahaField: { file: { accept: "image/*" } } },
      undefined,
      { chooseFile },
    );
    const choose = find<HTMLButtonElement>(element, ".btn-choose-file");
    expect(choose.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Choose or upload file for Featured",
    );
    // With the file browser's icon
    expect(choose.firstElementChild!.classList).toContain("icon-folder_open");
    choose.click();
    await vi.waitFor(() =>
      expect(changes).toEqual([
        { path: "featured", value: "/news/a/hero.png" },
      ]),
    );
    expect(chooseFile).toHaveBeenCalledWith("image");
    choose.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(changes).toHaveLength(1);

    // Without a chooser, there's no button
    const { element: without } = await setup("featured", {
      $edahaField: { file: true },
    });
    expect(without.querySelector(".btn-choose-file")).toBeNull();
  });

  it("should show a map's fields in a group, marking the required ones", async () => {
    const { element, changes } = await setup(
      "credit",
      {
        title: "Credit",
        type: "object",
        description: "Who made it",
        properties: {
          name: { type: "string", $edahaField: { text: true } },
          email: { type: "string", $edahaField: { email: true } },
        },
        required: ["name"],
      },
      { name: "Matt" },
      {
        problems: [
          {
            path: "credit/email",
            message: 'must match format "email"',
            level: "error",
          },
        ],
      },
    );
    const group = find(element, "fieldset");
    expect(find(group, "legend").textContent).toBe("Credit");
    expect(group.getAttribute("aria-describedby")).toBe(
      "meta-credit-description",
    );
    const name = find<HTMLInputElement>(element, "#meta-credit-name");
    expect(name.value).toBe("Matt");
    expect(name.required).toBe(true);
    const email = find<HTMLInputElement>(element, "#meta-credit-email");
    expect(email.required).toBe(false);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    input(email, "a@b.c");
    expect(changes).toEqual([{ path: "credit/email", value: "a@b.c" }]);
    // Without a value, its fields are empty, and without problems it isn't described
    const { element: empty } = await setup("credit", {
      type: "object",
      properties: { name: { $edahaField: { text: true } } },
    });
    expect(find<HTMLInputElement>(empty, "input").value).toBe("");
    // Fields hidden by their conditions aren't shown
    const { element: hiding } = await setup(
      "credit",
      {
        type: "object",
        properties: {
          name: { $edahaField: { text: true } },
          email: { $edahaField: { email: true } },
        },
      },
      { name: "A", email: "a@b.c" },
      { hiddenFields: new Set(["credit.email"]) },
    );
    expect(hiding.querySelectorAll("input")).toHaveLength(1);
    expect(find<HTMLInputElement>(hiding, "input").value).toBe("A");
    expect(find(empty, "fieldset").hasAttribute("aria-describedby")).toBe(
      false,
    );
  });

  it("should show a list's items with Delete buttons, and an Add button up to its most", async () => {
    const schema: MetadataSchema = {
      title: "Images",
      type: "array",
      items: { type: "string", $edahaField: { text: true } },
      maxItems: 3,
    };
    const { element, changes } = await setup("images", schema, ["a", "b"]);
    expect(
      [...element.querySelectorAll(".metadata-item label")].map((l) =>
        l.textContent?.trim(),
      ),
    ).toEqual(["Images 1", "Images 2"]);
    input(find<HTMLInputElement>(element, "#meta-images-1"), "c");
    button(element, "Delete Images 1").click();
    button(element, "Add to Images").click();
    expect(changes).toEqual([
      { path: "images/1", value: "c" },
      { path: "images", value: ["b"] },
      { path: "images", value: ["a", "b", undefined] },
    ]);
    element.value = ["a", "b", "c"];
    await element.updateComplete;
    expect(button(element, "Add to Images").disabled).toBe(true);
    // Without a value, or without a most, it can always be added to
    const { element: empty } = await setup("images", {
      ...schema,
      maxItems: undefined,
    });
    expect(empty.querySelectorAll(".metadata-item")).toHaveLength(0);
    expect(button(empty, "Add to Images").disabled).toBe(false);
  });

  it("should fire metadata-blur when focus leaves the field, not when it moves inside it", async () => {
    const { element, blurs } = await setup("credit", {
      type: "object",
      properties: {
        name: { $edahaField: { text: true } },
        email: { $edahaField: { email: true } },
      },
    });
    const outside = document.createElement("button");
    document.body.append(outside);
    const name = find<HTMLInputElement>(element, "#meta-credit-name");
    const email = find<HTMLInputElement>(element, "#meta-credit-email");
    name.focus();
    email.focus();
    // Moving from name to email leaves the name field, but not the group
    expect(blurs).toEqual(["credit/name"]);
    outside.focus();
    expect(blurs).toEqual(["credit/name", "credit/email", "credit"]);
    const list = await setup(
      "tags",
      {
        type: "array",
        items: { $edahaField: { text: true } },
      },
      ["a"],
    );
    find<HTMLInputElement>(list.element, "input").focus();
    outside.focus();
    expect(list.blurs).toEqual(["tags/0", "tags"]);
    const radio = await setup("mood", {
      enum: ["a"],
      $edahaField: { radio: true },
    });
    find<HTMLInputElement>(radio.element, "input").focus();
    outside.focus();
    expect(radio.blurs).toEqual(["mood"]);
  });
});
