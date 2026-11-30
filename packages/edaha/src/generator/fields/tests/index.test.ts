import { describe, expect, it } from "vitest";
import {
  checkConditions,
  checkFieldExtensions,
  fieldShown,
  matchesConditions,
  rejectSensitiveFields,
  resolveFields,
  valueAt,
  withFieldEnvironment,
  withoutSensitiveFields,
  type MatchCondition,
} from "..";
import type { MetadataDefinitions } from "../../metadata";

/** Fields like the brief's Bandcamp options */
const FIELDS: MetadataDefinitions = {
  layout: {
    type: "string",
    enum: ["slim", "artwork-only", "large"],
    $edahaField: { select: true, defaultValue: "large" },
  },
  artwork: {
    type: "string",
    $edahaField: {
      checkbox: { value: "none" },
      showWhen: {
        or: [
          ["layout", "=", "slim"],
          ["layout", "=", "large"],
        ],
      },
    },
  },
  tracklist: {
    type: "boolean",
    $edahaField: {
      checkbox: true,
      defaultValue: false,
      hideWhen: ["layout", "=", "slim"],
    },
  },
  minimal: {
    type: "boolean",
    $edahaField: {
      checkbox: true,
      showWhen: {
        or: [
          ["layout", "=", "artwork-only"],
          ["layout", "=", "large"],
        ],
      },
      hideWhen: ["artwork", "=", "none"],
    },
  },
};

describe("checkConditions and checkFieldExtensions", () => {
  it("should accept conditions and groups of them", () => {
    for (const conditions of [
      ["layout", "=", "slim"],
      ["count", ">=", 2],
      ["layout", "not-in", ["slim", null]],
      { and: [["a", "!=", true], { or: [["b", "<", 1]] }] },
      [{ or: { and: [["a", "=", 1]] } }, { and: [["b", "=", 2]] }],
    ])
      expect(() => checkConditions(conditions, "showWhen")).not.toThrow();
  });

  it("should name what is wrong", () => {
    for (const conditions of [
      ["layout", "="],
      ["", "=", 1],
      ["layout", "~", 1],
      ["layout", "=", [1]],
      ["layout", "in", "slim"],
      ["layout", "in", [{}]],
    ])
      expect(() => checkConditions(conditions, "showWhen")).toThrow(
        "showWhen must be a condition like",
      );
    expect(() => checkConditions({ or: [["a", "=", {}]] }, "x")).toThrow(
      "x.or.0 must be a condition like",
    );
    for (const conditions of [{}, { and: [], or: [] }, { not: [] }, 1, null])
      expect(() => checkConditions(conditions, "x")).toThrow(
        'x must be a condition, or a group with one "and" or "or" list',
      );
  });

  it("should check default values and both kinds of conditions", () => {
    expect(() =>
      checkFieldExtensions(
        { text: true, defaultValue: null, showWhen: ["a", "=", 1] },
        "field",
      ),
    ).not.toThrow();
    expect(() =>
      checkFieldExtensions({ text: true, defaultValue: [1] }, "field"),
    ).toThrow("field.defaultValue must be text, a number, true, false or null");
    expect(() =>
      checkFieldExtensions({ text: true, hideWhen: "a" }, "field"),
    ).toThrow("field.hideWhen must be a condition, or a group");
  });
});

describe("valueAt", () => {
  it("should find values at dot paths", () => {
    const values = { credit: { name: "Ann" }, images: ["a.png"] };
    expect(valueAt(values, "credit.name")).toBe("Ann");
    expect(valueAt(values, "images.0")).toBe("a.png");
    expect(valueAt(values, "credit.name.first")).toBeUndefined();
    expect(valueAt(values, "missing.name")).toBeUndefined();
  });
});

describe("matchesConditions", () => {
  const values = { layout: "slim", count: 3, on: true, empty: null };

  it("should compare values", () => {
    expect(matchesConditions(values, ["layout", "=", "slim"])).toBe(true);
    expect(matchesConditions(values, ["layout", "!=", "slim"])).toBe(false);
    // A missing value equals null
    expect(matchesConditions(values, ["missing", "=", null])).toBe(true);
    expect(matchesConditions(values, ["empty", "!=", null])).toBe(false);
    expect(matchesConditions(values, ["on", "=", true])).toBe(true);
    expect(matchesConditions(values, ["count", ">", 2])).toBe(true);
    expect(matchesConditions(values, ["count", ">=", 4])).toBe(false);
    expect(matchesConditions(values, ["count", "<", 3])).toBe(false);
    expect(matchesConditions(values, ["count", "<=", 3])).toBe(true);
    expect(matchesConditions(values, ["layout", "<", "t"])).toBe(true);
    // Only numbers with numbers, and text with text, are in order
    expect(matchesConditions(values, ["count", ">", "2"])).toBe(false);
    expect(matchesConditions(values, ["on", ">", false])).toBe(false);
    expect(matchesConditions(values, ["layout", "in", ["large", "slim"]])).toBe(
      true,
    );
    expect(matchesConditions(values, ["layout", "not-in", ["slim"]])).toBe(
      false,
    );
    expect(matchesConditions(values, ["missing", "in", [null]])).toBe(true);
  });

  it("should match groups of conditions", () => {
    const slim: MatchCondition = ["layout", "=", "slim"];
    const many: MatchCondition = ["count", ">", 5];
    expect(matchesConditions(values, { and: [slim, many] })).toBe(false);
    expect(matchesConditions(values, { or: [slim, many] })).toBe(true);
    expect(matchesConditions(values, { or: slim })).toBe(true);
    expect(matchesConditions(values, { and: many })).toBe(false);
    // Nested groups, and a list of groups that must all match
    expect(
      matchesConditions(values, {
        or: [{ and: [many] }, { or: { and: [slim] } }],
      }),
    ).toBe(true);
    expect(matchesConditions(values, [{ or: [slim] }, { and: [many] }])).toBe(
      false,
    );
  });

  it("resolves root references through condition groups without changing local paths", () => {
    const local = { enabled: false, "#rooted": true };
    const root = { enabled: true, settings: { mode: "large" } };
    expect(
      matchesConditions(
        local,
        {
          and: [
            ["enabled", "=", false],
            { or: [["#root.settings.mode", "=", "large"]] },
            ["#root.enabled", "=", true],
          ],
        },
        root,
      ),
    ).toBe(true);
    expect(matchesConditions(local, ["#rooted", "=", true], root)).toBe(true);
    expect(matchesConditions(local, ["#root.missing", "=", null], root)).toBe(
      true,
    );
    expect(matchesConditions(root, ["#root.enabled", "=", true])).toBe(true);
    expect(matchesConditions(local, ["#root", "!=", null], root)).toBe(true);
  });
});

describe("fieldShown", () => {
  it("should show a field when its showWhen matches and its hideWhen doesn't", () => {
    const field = {
      showWhen: ["layout", "=", "large"],
      hideWhen: ["artwork", "=", "none"],
    } as const;
    expect(fieldShown(undefined, {})).toBe(true);
    expect(fieldShown({}, {})).toBe(true);
    expect(fieldShown(field, { layout: "large" })).toBe(true);
    expect(fieldShown(field, { layout: "slim" })).toBe(false);
    expect(fieldShown(field, { layout: "large", artwork: "none" })).toBe(false);
  });
});

describe("resolveFields", () => {
  it("uses environment values only as fallbacks without saving them", () => {
    const schemas: MetadataDefinitions = {
      label: {
        type: "string",
        $edahaField: { text: true, env: "LABEL", defaultValue: "default" },
      },
      group: {
        type: "object",
        properties: {
          nested: { type: "string", $edahaField: { text: true, env: "LABEL" } },
        },
      },
    };
    const configured = withFieldEnvironment(schemas, { LABEL: "from-env" });
    expect(resolveFields(configured, {}).values).toEqual({
      label: "from-env",
      group: { nested: "from-env" },
    });
    expect(resolveFields(configured, { label: "saved" }).values.label).toBe(
      "saved",
    );
    expect(
      resolveFields(configured, {}, { omitEnvironmentValues: true }).values,
    ).toEqual({ group: {} });
    expect(
      resolveFields(withFieldEnvironment(schemas, {}), {}).values.label,
    ).toBe("default");
    expect(() =>
      withFieldEnvironment(
        {
          bad: { type: "number", $edahaField: { number: true, env: "BAD" } },
        },
        {},
      ),
    ).toThrow("requires a string field");
  });

  it("removes nested sensitive values and rejects sensitive content schemas", () => {
    const schemas: MetadataDefinitions = {
      group: {
        type: "object",
        properties: {
          secret: {
            type: "string",
            $edahaField: { text: true, sensitive: true },
          },
          visible: { type: "string", $edahaField: { text: true } },
        },
      },
    };
    expect(
      withoutSensitiveFields(schemas, {
        group: { secret: "secret", visible: "kept" },
      }),
    ).toEqual({ group: { visible: "kept" } });
    expect(() => rejectSensitiveFields(schemas, "metadata")).toThrow(
      "metadata.group.secret is sensitive",
    );
  });
  it("should fill in shown fields' defaults and leave out hidden fields' values", () => {
    expect(resolveFields(FIELDS, {})).toEqual({
      values: { layout: "large", tracklist: false },
      hidden: new Set(),
    });
    expect(
      resolveFields(FIELDS, { layout: "slim", tracklist: true, minimal: true }),
    ).toEqual({
      values: { layout: "slim" },
      hidden: new Set(["tracklist", "minimal"]),
    });
    // Hiding a value shows another
    expect(
      resolveFields(FIELDS, {
        layout: "artwork-only",
        artwork: "none",
        minimal: true,
      }),
    ).toEqual({
      values: { layout: "artwork-only", tracklist: false, minimal: true },
      hidden: new Set(["artwork"]),
    });
    expect(resolveFields(FIELDS, { artwork: "none", minimal: true })).toEqual({
      values: { layout: "large", artwork: "none", tracklist: false },
      hidden: new Set(["minimal"]),
    });
  });

  it("should give values in the fields' order, then values without a field", () => {
    expect(
      Object.keys(
        resolveFields(FIELDS, { other: 1, tracklist: true, layout: "large" })
          .values,
      ),
    ).toEqual(["layout", "tracklist", "other"]);
  });

  it("should apply conditions to groups and the fields in them", () => {
    const fields: MetadataDefinitions = {
      credit: {
        type: "object",
        properties: {
          name: {
            type: "string",
            $edahaField: { text: true, defaultValue: "Ann" },
          },
          url: {
            type: "string",
            $edahaField: { url: true, showWhen: ["name", "!=", "Ann"] },
          },
        },
        $edahaField: { hideWhen: ["off", "=", true] },
      },
      off: { type: "boolean", $edahaField: { checkbox: true } },
      // A group without its own $edahaField
      extra: { type: "object", properties: {} },
    };
    expect(resolveFields(fields, { credit: { url: "x" } })).toEqual({
      values: { credit: { name: "Ann" } },
      hidden: new Set(["credit.url"]),
    });
    expect(
      resolveFields(fields, { credit: { name: "Bo", url: "x" }, off: true }),
    ).toEqual({
      values: { off: true },
      hidden: new Set(["credit", "credit.name", "credit.url"]),
    });
    // A group's value that isn't a map is replaced to hold its fields' defaults
    expect(resolveFields(fields, { credit: "Ann" }).values).toEqual({
      credit: { name: "Ann" },
    });
  });

  it("should stop when conditions contradict each other", () => {
    const fields: MetadataDefinitions = {
      a: {
        type: "string",
        $edahaField: {
          text: true,
          defaultValue: "x",
          hideWhen: ["b", "=", "y"],
        },
      },
      b: {
        type: "string",
        $edahaField: {
          text: true,
          defaultValue: "y",
          hideWhen: ["a", "=", "x"],
        },
      },
    };
    // It still gives values
    expect(resolveFields(fields, {}).values).toBeTypeOf("object");
  });

  it("resolves defaults and conditions independently inside nested lists", () => {
    const fields: MetadataDefinitions = {
      entries: {
        type: "array",
        items: {
          type: "object",
          properties: {
            enabled: {
              type: "boolean",
              $edahaField: { checkbox: true, defaultValue: false },
            },
            note: {
              type: "string",
              $edahaField: {
                text: true,
                showWhen: ["enabled", "=", true],
                defaultValue: "Ready",
              },
            },
            details: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  enabled: { type: "boolean", $edahaField: { checkbox: true } },
                  value: {
                    type: "string",
                    $edahaField: {
                      text: true,
                      hideWhen: ["enabled", "=", false],
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    const input = {
      entries: [
        {
          enabled: true,
          details: [
            { enabled: false, value: "hidden" },
            { enabled: true, value: "shown" },
          ],
        },
        { note: "hidden", details: [] },
      ],
    };
    expect(resolveFields(fields, input)).toEqual({
      values: {
        entries: [
          {
            enabled: true,
            note: "Ready",
            details: [{ enabled: false }, { enabled: true, value: "shown" }],
          },
          { enabled: false, details: [] },
        ],
      },
      hidden: new Set(["entries.0.details.0.value", "entries.1.note"]),
    });
    expect(input.entries[1]?.note).toBe("hidden");
  });

  it("uses only the containing object for each field's conditions", () => {
    const schema: MetadataDefinitions = {
      enabled: { type: "boolean", $edahaField: { checkbox: true } },
      entries: {
        type: "array",
        items: {
          type: "object",
          properties: {
            enabled: { type: "boolean", $edahaField: { checkbox: true } },
            note: {
              type: "string",
              $edahaField: { text: true, showWhen: ["enabled", "=", true] },
            },
            nested: {
              type: "object",
              properties: {
                enabled: { type: "boolean", $edahaField: { checkbox: true } },
                detail: {
                  type: "string",
                  $edahaField: { text: true, showWhen: ["enabled", "=", true] },
                },
                rootOnly: {
                  type: "string",
                  $edahaField: {
                    text: true,
                    showWhen: ["rootOnly", "=", true],
                  },
                },
              },
            },
          },
        },
      },
    };
    const result = resolveFields(schema, {
      enabled: true,
      rootOnly: true,
      entries: [
        {
          enabled: true,
          note: "one",
          nested: { enabled: false, detail: "hidden", rootOnly: "hidden" },
        },
        {
          enabled: false,
          note: "hidden",
          nested: { enabled: true, detail: "two" },
        },
      ],
    });
    expect(result.values).toEqual({
      enabled: true,
      rootOnly: true,
      entries: [
        { enabled: true, note: "one", nested: { enabled: false } },
        { enabled: false, nested: { enabled: true, detail: "two" } },
      ],
    });
    expect(result.hidden).toEqual(
      new Set([
        "entries.0.nested.detail",
        "entries.0.nested.rootOnly",
        "entries.1.note",
        "entries.1.nested.rootOnly",
      ]),
    );
  });

  it("allows dot paths into the containing object's descendants", () => {
    const fields: MetadataDefinitions = {
      group: {
        type: "object",
        properties: {
          options: {
            type: "object",
            properties: {
              enabled: {
                type: "boolean",
                $edahaField: { checkbox: true, defaultValue: true },
              },
            },
          },
          note: {
            type: "string",
            $edahaField: {
              text: true,
              showWhen: ["options.enabled", "=", true],
            },
          },
        },
      },
    };
    expect(
      resolveFields(fields, { group: { options: {}, note: "shown" } }).values,
    ).toEqual({ group: { options: { enabled: true }, note: "shown" } });
  });

  it("uses resolved root values in nested objects and list item conditions", () => {
    const fields: MetadataDefinitions = {
      enabled: {
        type: "boolean",
        $edahaField: { checkbox: true, defaultValue: true },
      },
      entries: {
        type: "array",
        items: {
          type: "object",
          $edahaField: { showWhen: ["#root.enabled", "=", true] },
          properties: {
            enabled: { type: "boolean", $edahaField: { checkbox: true } },
            note: {
              type: "string",
              $edahaField: {
                text: true,
                showWhen: {
                  and: [
                    ["enabled", "=", true],
                    ["#root.enabled", "=", true],
                  ],
                },
              },
            },
            nested: {
              type: "object",
              properties: {
                text: {
                  type: "string",
                  $edahaField: {
                    text: true,
                    hideWhen: ["#root.enabled", "=", false],
                  },
                },
              },
            },
          },
        },
      },
      labels: {
        type: "array",
        items: {
          type: "string",
          $edahaField: { text: true, showWhen: ["#root.enabled", "=", true] },
        },
      },
    };
    const entries = [
      { enabled: true, note: "shown", nested: { text: "shown" } },
      { enabled: false, note: "hidden", nested: { text: "shown" } },
    ];
    expect(resolveFields(fields, { entries, labels: ["one"] }).values).toEqual({
      enabled: true,
      entries: [entries[0], { enabled: false, nested: { text: "shown" } }],
      labels: ["one"],
    });
    expect(
      resolveFields(fields, { enabled: false, entries, labels: ["one"] })
        .values,
    ).toEqual({ enabled: false, entries: [], labels: [] });
  });

  it("rechecks root conditions after a root field is hidden", () => {
    const fields: MetadataDefinitions = {
      enabled: {
        type: "boolean",
        $edahaField: {
          checkbox: true,
          defaultValue: true,
          hideWhen: ["off", "=", true],
        },
      },
      off: { type: "boolean", $edahaField: { checkbox: true } },
      group: {
        type: "object",
        properties: {
          note: {
            type: "string",
            $edahaField: { text: true, showWhen: ["#root.enabled", "=", true] },
          },
        },
      },
    };
    expect(
      resolveFields(fields, { off: true, group: { note: "hidden" } }),
    ).toEqual({
      values: { off: true, group: {} },
      hidden: new Set(["enabled", "group.note"]),
    });
  });

  it("removes hidden list items without shifting indices until conditions finish", () => {
    const fields: MetadataDefinitions = {
      items: {
        type: "array",
        items: {
          type: "object",
          $edahaField: { hideWhen: ["hidden", "=", true] },
          properties: {
            hidden: { type: "boolean", $edahaField: { checkbox: true } },
            name: { type: "string", $edahaField: { text: true } },
          },
        },
      },
    };
    const values = {
      items: [
        { hidden: true, name: "A" },
        { hidden: false, name: "B" },
      ],
    };
    const hidden = new Set(["items.0", "items.0.hidden", "items.0.name"]);
    expect(resolveFields(fields, values)).toEqual({
      values: { items: [{ hidden: false, name: "B" }] },
      hidden,
    });
    expect(
      resolveFields(fields, values, { preserveListIndices: true }),
    ).toEqual({
      values: { items: [undefined, { hidden: false, name: "B" }] },
      hidden,
    });
  });

  it("applies defaults to scalar items and conditions to their list", () => {
    const fields: MetadataDefinitions = {
      show: { type: "boolean", $edahaField: { checkbox: true } },
      items: {
        type: "array",
        $edahaField: { showWhen: ["show", "=", true] },
        items: {
          type: "string",
          $edahaField: {
            text: true,
            defaultValue: "new",
          },
        },
      },
    };
    expect(
      resolveFields(fields, { show: true, items: [undefined, "kept"] }).values,
    ).toEqual({
      show: true,
      items: ["new", "kept"],
    });
    expect(resolveFields(fields, { show: false, items: ["a", "b"] })).toEqual({
      values: { show: false },
      hidden: new Set(["items", "items.0", "items.1"]),
    });
  });

  it("does not use root values for conditions on scalar list items", () => {
    const fields: MetadataDefinitions = {
      show: { type: "boolean", $edahaField: { checkbox: true } },
      items: {
        type: "array",
        items: {
          type: "string",
          $edahaField: { text: true, showWhen: ["show", "=", true] },
        },
      },
    };
    expect(resolveFields(fields, { show: true, items: ["a"] })).toEqual({
      values: { show: true, items: [] },
      hidden: new Set(["items.0"]),
    });
  });

  it("uses item defaults to keep an item hidden by its own condition", () => {
    const fields: MetadataDefinitions = {
      entries: {
        type: "array",
        items: {
          type: "object",
          $edahaField: { hideWhen: ["off", "=", true] },
          properties: {
            off: {
              type: "boolean",
              $edahaField: { checkbox: true, defaultValue: true },
            },
          },
        },
      },
    };
    expect(resolveFields(fields, { entries: [{}] })).toEqual({
      values: { entries: [] },
      hidden: new Set(["entries.0", "entries.0.off"]),
    });
  });
});
