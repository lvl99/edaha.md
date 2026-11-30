// Default values and show/hide conditions of editor fields (`$edahaField`), for article metadata and embed options.
// Has no Node.js imports, so the editor's page can use it too.
import type { MetadataSchema } from "../metadata/index.ts";

/** A value a condition compares with */
export type ConditionValue = string | number | boolean | null;

/** Operators comparing a value with one value */
export type ConditionOperator = "=" | "!=" | ">" | ">=" | "<" | "<=";

/** Operators checking whether a value is in a list of values */
export type ConditionListOperator = "in" | "not-in";

/**
 * One condition: a value's path in the field's containing object (or `#root` for the root), an operator, and what it
 * is compared with.
 *
 * @example
 * ["layout", "=", "large"]
 * ["layout", "in", ["slim", "large"]]
 */
export type MatchCondition =
  | readonly [string, ConditionOperator, ConditionValue]
  | readonly [string, ConditionListOperator, readonly ConditionValue[]];

/** Conditions that must all match (`and`), or any of which must match (`or`) */
export type MatchConditionsUnion =
  { readonly and: FieldConditions } | { readonly or: FieldConditions };

/** One group of conditions, or a list of conditions and groups that must all match */
export type MatchConditions = MatchConditionsUnion | readonly FieldConditions[];

/** A field's `showWhen` or `hideWhen`: one condition, or groups of them */
export type FieldConditions = MatchCondition | MatchConditions;

/** The settings `$edahaField` can have besides the field's kind and labels */
export interface EdahaFieldExtensions {
  /** The value used when there is none (also saved by the editor) */
  defaultValue?: ConditionValue | undefined;
  /** Show the field (and keep its value) only when these match */
  showWhen?: FieldConditions | undefined;
  /** Hide the field (and leave out its value) when these match */
  hideWhen?: FieldConditions | undefined;
  /** The environment variable used when there is no saved value */
  env?: string | undefined;
  /** Runtime value supplied by the backend, never a saved field value */
  envValue?: string | undefined;
}

/** Operators comparing with one value */
const OPERATORS = ["=", "!=", ">", ">=", "<", "<="];

/** Operators comparing with a list of values */
const LIST_OPERATORS = ["in", "not-in"];

/** Whether a value can be compared by a condition */
const isConditionValue = (value: unknown): value is ConditionValue =>
  value === null || ["string", "number", "boolean"].includes(typeof value);

/** Whether a value is one condition (rather than a list of groups) */
const isCondition = (value: unknown): value is MatchCondition =>
  Array.isArray(value) && typeof value[0] === "string";

/** Whether conditions are a list of conditions and groups (rather than one condition or group) */
const isConditionList = (
  value: FieldConditions,
): value is readonly FieldConditions[] =>
  Array.isArray(value) && !isCondition(value);

/**
 * Check a field's `showWhen` or `hideWhen` is made of conditions and `and`/`or` groups. Throws an Error naming where
 * the problem is.
 *
 * @example
 * checkConditions({ or: [["layout", "=", "slim"], ["layout", "=", "large"]] }, '"showWhen"');
 */
export const checkConditions = (value: unknown, what: string): void => {
  if (isCondition(value)) {
    const [path, operator, compared] = value as readonly unknown[];
    const valid =
      value.length === 3 &&
      path !== "" &&
      (OPERATORS.includes(operator as string)
        ? isConditionValue(compared)
        : LIST_OPERATORS.includes(operator as string) &&
          Array.isArray(compared) &&
          compared.every(isConditionValue));
    if (!valid)
      throw new Error(
        `${what} must be a condition like ["layout", "=", "large"] (operators: ${[...OPERATORS, ...LIST_OPERATORS].join(" ")}; "in" and "not-in" compare with a list of values), got ${JSON.stringify(value)}`,
      );
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => checkConditions(item, `${what}.${index}`));
    return;
  }
  const keys =
    value && typeof value === "object" ? Object.keys(value) : undefined;
  if (keys?.length !== 1 || !["and", "or"].includes(keys[0] as string))
    throw new Error(
      `${what} must be a condition, or a group with one "and" or "or" list of conditions, got ${JSON.stringify(value)}`,
    );
  checkConditions(
    (value as Record<string, unknown>)[keys[0] as string],
    `${what}.${keys[0] as string}`,
  );
};

/**
 * Check an `$edahaField`'s `defaultValue`, `showWhen` and `hideWhen`. Throws an Error naming where the problem is.
 *
 * @example
 * checkFieldExtensions({ select: true, defaultValue: "large" }, '"metadata.layout.$edahaField"');
 */
export const checkFieldExtensions = (
  field: Record<string, unknown>,
  what: string,
): void => {
  if (
    field.env !== undefined &&
    (typeof field.env !== "string" || !field.env.trim())
  )
    throw new Error(
      `${what}.env must be a non-empty environment variable name`,
    );
  if (field.defaultValue !== undefined && !isConditionValue(field.defaultValue))
    throw new Error(
      `${what}.defaultValue must be text, a number, true, false or null`,
    );
  for (const name of ["showWhen", "hideWhen"])
    if (field[name] !== undefined)
      checkConditions(field[name], `${what}.${name}`);
};

/** Attach available environment values to field schemas, including nested fields */
export const withFieldEnvironment = (
  schemas: Record<string, MetadataSchema>,
  env: Record<string, string | undefined>,
  allowSensitive = false,
): Record<string, MetadataSchema> => {
  const resolveSchema = (
    schema: MetadataSchema,
    path: string,
  ): MetadataSchema => {
    const field = schema.$edahaField;
    if (field?.env !== undefined) {
      if (typeof field.env !== "string" || !field.env.trim())
        throw new Error(
          `${path}.$edahaField.env must be a non-empty environment variable name`,
        );
      if (schema.type !== "string")
        throw new Error(`${path}.$edahaField.env requires a string field`);
    }
    const fieldWithoutValue = Object.fromEntries(
      Object.entries(field ?? {}).filter(([key]) => key !== "envValue"),
    );
    return {
      ...schema,
      ...(field
        ? {
            $edahaField: {
              ...fieldWithoutValue,
              ...((allowSensitive || field.sensitive !== true) &&
              typeof field.env === "string" &&
              env[field.env] !== undefined
                ? { envValue: env[field.env] }
                : {}),
            },
          }
        : {}),
      ...(schema.properties
        ? {
            properties: Object.fromEntries(
              Object.entries(schema.properties).map(([key, child]) => [
                key,
                resolveSchema(child, `${path}.properties.${key}`),
              ]),
            ),
          }
        : {}),
      ...(schema.items
        ? { items: resolveSchema(schema.items, `${path}.items`) }
        : {}),
    };
  };
  return Object.fromEntries(
    Object.entries(schemas).map(([key, schema]) => [
      key,
      resolveSchema(schema, key),
    ]),
  );
};

/** Whether any field in a schema is sensitive */
export const hasSensitiveFields = (
  schemas: Record<string, MetadataSchema>,
): boolean => {
  const sensitive = (schema: MetadataSchema): boolean =>
    schema.$edahaField?.sensitive === true ||
    Object.values(schema.properties ?? {}).some(sensitive) ||
    (schema.items !== undefined && sensitive(schema.items));
  return Object.values(schemas).some(sensitive);
};

/** Whether a metadata validation path points into a sensitive field */
export const isSensitiveFieldPath = (
  schemas: Record<string, MetadataSchema>,
  path: string,
): boolean => {
  const [key, ...parts] = path.split("/");
  let schema = schemas[key as string];
  for (const part of parts) {
    if (schema?.$edahaField?.sensitive === true) return true;
    schema =
      schema?.type === "array" ? schema.items : schema?.properties?.[part];
  }
  return schema?.$edahaField?.sensitive === true;
};

/** Reject sensitive fields in content that can be rendered into site files */
export const rejectSensitiveFields = (
  schemas: Record<string, MetadataSchema>,
  path: string,
): void => {
  const check = (schema: MetadataSchema, name: string): void => {
    if (schema.$edahaField?.sensitive === true)
      throw new Error(
        `${name} is sensitive; sensitive fields are only supported by publishers`,
      );
    for (const [key, child] of Object.entries(schema.properties ?? {}))
      check(child, `${name}.${key}`);
    if (schema.items) check(schema.items, `${name}[]`);
  };
  for (const [key, schema] of Object.entries(schemas))
    check(schema, `${path}.${key}`);
};

/** Remove sensitive values from fields, including nested objects and lists */
export const withoutSensitiveFields = (
  schemas: Record<string, MetadataSchema>,
  values: Record<string, unknown>,
): Record<string, unknown> => {
  const clean = (schema: MetadataSchema, value: unknown): unknown => {
    if (schema.$edahaField?.sensitive === true) return undefined;
    if (Array.isArray(value) && schema.items)
      return value
        .map((item) => clean(schema.items as MetadataSchema, item))
        .filter((item) => item !== undefined);
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      schema.properties
    )
      return withoutSensitiveFields(
        schema.properties,
        value as Record<string, unknown>,
      );
    return value;
  };
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => {
      const schema = schemas[key];
      const result = schema ? clean(schema, value) : value;
      return result === undefined ? [] : [[key, result]];
    }),
  );
};

/**
 * The value at a dot path inside values, e.g. "credit.name" or "images.0".
 *
 * @example
 * valueAt({ credit: { name: "Ann" } }, "credit.name"); // "Ann"
 */
export const valueAt = (values: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object"
          ? (value as Record<string, unknown>)[key]
          : undefined,
      values,
    );

/** Compare a value with one value: equal (a missing value equals null), or in order (numbers or text only) */
const compare = (
  value: unknown,
  operator: string,
  compared: ConditionValue,
): boolean => {
  const equal = value === compared || (value ?? null) === compared;
  if (operator === "=") return equal;
  if (operator === "!=") return !equal;
  if (
    typeof value !== typeof compared ||
    !["number", "string"].includes(typeof value)
  )
    return false;
  const [a, b] = [value as number, compared as number];
  return operator === ">"
    ? a > b
    : operator === ">="
      ? a >= b
      : operator === "<"
        ? a < b
        : a <= b;
};

/**
 * Whether values match conditions: one condition, `and` (all match) or `or` (any match) groups, or a list (all match).
 * The `#root` path and `#root.` prefix use rootValues; by default the values are also the root.
 *
 * @example
 * matchesConditions({ layout: "slim" }, { or: [["layout", "=", "slim"], ["layout", "=", "large"]] }); // true
 * matchesConditions({ layout: "slim" }, ["layout", "in", ["large"]]); // false
 */
export const matchesConditions = (
  values: unknown,
  conditions: FieldConditions,
  rootValues: unknown = values,
): boolean => {
  if (isConditionList(conditions))
    return conditions.every((item) =>
      matchesConditions(values, item, rootValues),
    );
  if (isCondition(conditions)) {
    const [path, operator, compared] = conditions;
    const value =
      path === "#root"
        ? rootValues
        : path.startsWith("#root.")
          ? valueAt(rootValues, path.slice("#root.".length))
          : valueAt(values, path);
    if (operator !== "in" && operator !== "not-in")
      return compare(value, operator, compared as ConditionValue);
    const included = (compared as readonly ConditionValue[]).some((item) =>
      compare(value, "=", item),
    );
    return operator === "in" ? included : !included;
  }
  if ("and" in conditions)
    return matchesConditions(values, conditions.and, rootValues);
  const any = conditions.or;
  return isConditionList(any)
    ? any.some((item) => matchesConditions(values, item, rootValues))
    : matchesConditions(values, any, rootValues);
};

/**
 * Whether a field shows: its `showWhen` matches (or it has none), and its `hideWhen` doesn't (or it has none).
 *
 * @example
 * fieldShown({ checkbox: true, showWhen: ["layout", "=", "large"] }, { layout: "slim" }); // false
 */
export const fieldShown = (
  field: EdahaFieldExtensions | undefined,
  values: unknown,
  rootValues: unknown = values,
): boolean =>
  (!field?.showWhen || matchesConditions(values, field.showWhen, rootValues)) &&
  !(field?.hideWhen && matchesConditions(values, field.hideWhen, rootValues));

/** A field in a map of fields, and its path in the values */
interface FieldAt {
  path: string[];
  schema: MetadataSchema;
}

/** Every field in a map, including the fields of each existing list item, with parents first. */
const fieldsIn = (
  schemas: Record<string, MetadataSchema>,
  values: unknown,
  parent: string[] = [],
): FieldAt[] =>
  Object.entries(schemas).flatMap(([name, schema]) => {
    const field = { path: [...parent, name], schema };
    const value =
      values && typeof values === "object"
        ? (values as Record<string, unknown>)[name]
        : undefined;
    if (schema.type === "object" && schema.properties)
      return [field, ...fieldsIn(schema.properties, value, field.path)];
    if (schema.type === "array" && schema.items && Array.isArray(value))
      return [
        field,
        ...fieldsIn(
          Object.fromEntries(
            Array.from({ length: value.length }, (_, index) => [
              String(index),
              schema.items as MetadataSchema,
            ]),
          ),
          value,
          field.path,
        ),
      ];
    return [field];
  });

/** Set a value without mutation, leaving out map keys and retaining list indices for hidden items. */
const withValueAt = (
  values: Record<string, unknown> | unknown[],
  [key, ...rest]: string[],
  value: unknown,
): Record<string, unknown> | unknown[] => {
  const current = (values as Record<string, unknown>)[key as string];
  const next = rest.length
    ? withValueAt(
        current && typeof current === "object"
          ? (current as Record<string, unknown> | unknown[])
          : {},
        rest,
        value,
      )
    : value;
  if (Array.isArray(values)) {
    const copy = [...values];
    copy[Number(key)] = next;
    return copy;
  }
  return next === undefined
    ? Object.fromEntries(
        Object.entries(values).filter(([name]) => name !== key),
      )
    : { ...values, [key as string]: next };
};

/** Remove hidden list items after conditions have settled, without shifting paths while resolving them. */
const compactLists = (
  value: unknown,
  hidden: Set<string>,
  path: string[] = [],
): unknown => {
  const prefix = path.length ? `${path.join(".")}.` : "";
  if (![...hidden].some((key) => key.startsWith(prefix))) return value;
  if (Array.isArray(value))
    return value.flatMap((item, index) => {
      const childPath = [...path, String(index)];
      return hidden.has(childPath.join("."))
        ? []
        : [compactLists(item, hidden, childPath)];
    });
  if (
    value &&
    typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  )
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        compactLists(item, hidden, [...path, key]),
      ]),
    );
  return value;
};

/** Map a path in compacted values back to the original list indices. */
export const resolvedFieldPath = (
  compactPath: string,
  values: Record<string, unknown>,
  hidden: ReadonlySet<string>,
): string => {
  let value: unknown = values;
  const path: string[] = [];
  for (const part of compactPath.split("/")) {
    let key = part;
    if (Array.isArray(value) && /^\d+$/.test(part)) {
      const indices = Array.from(
        { length: value.length },
        (_, index) => index,
      ).filter((index) => !hidden.has([...path, String(index)].join(".")));
      const index = indices[Number(part)];
      if (index !== undefined) key = String(index);
    }
    path.push(key);
    value =
      value && typeof value === "object"
        ? (value as Record<string, unknown>)[key]
        : undefined;
  }
  return path.join("/");
};

/** Values with their fields' defaults and hidden fields applied, and which fields are hidden */
export interface ResolvedFields {
  /** The values: a shown field without a value has its default, and a hidden field's value is left out */
  values: Record<string, unknown>;
  /** The hidden fields' paths, in dot notation, e.g. "credit.name" */
  hidden: Set<string>;
}

/**
 * Apply fields' `defaultValue`, `showWhen` and `hideWhen` to values: shown fields without a value get their default,
 * and hidden fields' values (and those of fields in a hidden group) are left out. Conditions are checked again until
 * nothing changes, as hiding or filling in one value can show or hide another. The values are in the fields' order,
 * then any values without a field. `preserveListIndices` keeps hidden items as undefined for editing; by default
 * they are removed from the returned lists. Conditions use the field's containing object, or the item itself for a
 * list item's own conditions. Paths prefixed with `#root.` use the root values instead.
 *
 * @example
 * resolveFields(
 *   { layout: { type: "string", $edahaField: { select: true, defaultValue: "large" } },
 *     tracklist: { type: "boolean", $edahaField: { checkbox: true, hideWhen: ["layout", "=", "slim"] } } },
 *   { tracklist: true },
 * ); // { values: { layout: "large", tracklist: true }, hidden: Set {} }
 */
export const resolveFields = (
  schemas: Record<string, MetadataSchema>,
  values: Record<string, unknown>,
  options: {
    preserveListIndices?: boolean;
    omitEnvironmentValues?: boolean;
  } = {},
): ResolvedFields => {
  const fields = fieldsIn(schemas, values);
  /** The values with some fields hidden, and the others' defaults filled in */
  const apply = (hidden: Set<string>) =>
    fields.reduce((result, { path, schema }) => {
      const key = path.join(".");
      const { defaultValue, envValue } = (schema.$edahaField ??
        {}) as EdahaFieldExtensions;
      if (hidden.has(key))
        return valueAt(result, key) === undefined
          ? result
          : (withValueAt(result, path, undefined) as Record<string, unknown>);
      const fallback = envValue ?? defaultValue;
      return fallback !== undefined && valueAt(result, key) === undefined
        ? (withValueAt(result, path, fallback) as Record<string, unknown>)
        : result;
    }, values);
  const initial = apply(new Set());
  /** The fields hidden by the conditions, checked on the values (with a hidden group's fields hidden too) */
  const hiddenBy = (current: Record<string, unknown>) =>
    fields.reduce((hidden, { path, schema }) => {
      const parent = path.slice(0, -1).join(".");
      const originalItem = valueAt(initial, path.join("."));
      // A hidden list item's own conditions still need its original value to decide whether it can reappear.
      const conditionValues =
        Array.isArray(valueAt(values, parent)) &&
        valueAt(current, path.join(".")) === undefined &&
        originalItem !== undefined
          ? originalItem
          : Array.isArray(valueAt(values, parent))
            ? valueAt(current, path.join("."))
            : parent
              ? valueAt(current, parent)
              : current;
      if (
        hidden.has(parent) ||
        !fieldShown(
          schema.$edahaField as EdahaFieldExtensions,
          conditionValues,
          current,
        )
      )
        hidden.add(path.join("."));
      return hidden;
    }, new Set<string>());
  // Each round starts again from the given values, so a value hidden in one round can show in the next. It stops when
  // the same fields are hidden twice; the limit stops conditions that contradict each other going on forever.
  let hidden = new Set<string>();
  let current = initial;
  for (let round = 0; round <= fields.length; round++) {
    const next = hiddenBy(current);
    if ([...next].join("\0") === [...hidden].join("\0")) break;
    hidden = next;
    current = apply(hidden);
  }
  // In the fields' order, then any other values
  const order = Object.keys(schemas);
  const saved = options.omitEnvironmentValues
    ? fields.reduce((result, { path, schema }) => {
        const key = path.join(".");
        return schema.$edahaField?.envValue !== undefined &&
          valueAt(values, key) === undefined &&
          valueAt(result, key) !== undefined
          ? (withValueAt(result, path, undefined) as Record<string, unknown>)
          : result;
      }, current)
    : current;
  const resolved = options.preserveListIndices
    ? saved
    : (compactLists(saved, hidden) as Record<string, unknown>);
  const ordered = Object.fromEntries(
    Object.entries(resolved).sort(
      ([a], [b]) =>
        (order.indexOf(a) + 1 || Infinity) - (order.indexOf(b) + 1 || Infinity),
    ),
  );
  return { values: ordered, hidden };
};
