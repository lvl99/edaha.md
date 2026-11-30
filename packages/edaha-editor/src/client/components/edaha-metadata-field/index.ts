import { html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import DOMPurify from "dompurify";
import MarkdownIt from "markdown-it";
import type {
  FieldKind,
  MetadataProblem,
  MetadataSchema,
} from "@lvl99dotcom/edaha.md/generator/metadata";
import {
  checkboxValues,
  colourInputValue,
  colourValue,
  editorKind,
  fieldChoices,
  fieldDescription,
  fieldLabel,
  inputAttributes,
  inputValue,
  problemsAt,
} from "../../metadataForm/index.ts";
import { fieldOptions } from "@lvl99dotcom/edaha.md/generator/metadata";
import { defineElement } from "../define/index.ts";
import { icon } from "../../icons/index.ts";
import { acceptedKind, type FileChooser } from "../edaha-file-browser/index.ts";

/** Detail of the `metadata-change` event: the changed value's path (e.g. "credit/name") and its new value */
export interface MetadataChange {
  path: string;
  value: unknown;
}

/** Text read by screen readers only, e.g. which item a Delete button deletes */
const hidden = (text: string) =>
  html`<span class="visually-hidden">${text}</span>`;

/** A path as an id, e.g. "credit/name" as "meta-credit-name" */
const pathId = (path: string) => `meta-${path.replace(/[^\w-]/g, "-")}`;

const markdown = new MarkdownIt({ html: true });
const inlineTags = [
  "b",
  "br",
  "code",
  "del",
  "em",
  "i",
  "kbd",
  "mark",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
];
const blockTags = [
  "a",
  "blockquote",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
];

/** Render sanitized Markdown and HTML, with only inline, non-interactive content in labels. */
const fieldMarkup = (text: string, block = false) =>
  DOMPurify.sanitize(
    (block ? markdown.render(text) : markdown.renderInline(text)).trimEnd(),
    {
      ALLOWED_TAGS: block ? [...inlineTags, ...blockTags] : inlineTags,
      ALLOWED_ATTR: block ? ["href", "title"] : [],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    },
  );

/** Read the rendered label as text for messages and button names. */
const fieldText = (text: string) => {
  const template = document.createElement("template");
  template.innerHTML = fieldMarkup(text);
  return template.content.textContent ?? "";
};

/**
 * One custom metadata value's field, built from its schema: an input, textarea, select, checkboxes, radio buttons or
 * a file chooser, a group of fields for a map, or a list of fields with Add and Delete buttons. Its label and
 * description come from `$edahaField` (or the schema), and its problems show above it. Rendered in the light DOM.
 *
 * Fires `metadata-change` (detail: {@link MetadataChange}) when the value changes, and `metadata-blur` (detail: the
 * path) when focus leaves the field.
 *
 * @example
 * html`<edaha-metadata-field path="featured" .schema=${schema} .value=${value}></edaha-metadata-field>`
 */
export class EdahaMetadataField extends LitElement {
  static override properties = {
    path: {},
    label: {},
    schema: { attribute: false },
    value: { attribute: false },
    rawValue: { attribute: false },
    problems: { attribute: false },
    hiddenFields: { attribute: false },
    required: { type: Boolean },
    chooseFile: { attribute: false },
    fileUrl: { attribute: false },
  };

  /** The value's path from the article's settings, e.g. "featured", "credit/name" or "images/2" */
  declare path: string;
  /** The label, when it isn't the schema's (e.g. "Images 2" for a list's item) */
  declare label?: string | undefined;
  declare schema: MetadataSchema;
  declare value: unknown;
  /** The original value, before hidden fields are removed, for list operations. */
  declare rawValue?: unknown;
  /** Problems with the article's metadata (those for this value, and inside it, show) */
  declare problems: MetadataProblem[];
  /** The paths (in dot notation, e.g. "credit.name") of fields hidden by their conditions, which aren't shown */
  declare hiddenFields: ReadonlySet<string>;
  declare required: boolean;
  /** Lets the user choose a file, or upload one, in the file browser, for file fields; without it they can't be set */
  declare chooseFile?: FileChooser | undefined;
  /** The URL a file name is shown at, for file fields */
  declare fileUrl?: ((name: string) => string | undefined) | undefined;

  constructor() {
    super();
    this.path = "";
    this.schema = {};
    this.problems = [];
    this.hiddenFields = new Set();
    this.required = false;
  }

  protected override createRenderRoot() {
    return this;
  }

  /** Change the value at a path inside this one (or this one), telling the article */
  private change(path: string, value: unknown) {
    this.dispatchEvent(
      new CustomEvent<MetadataChange>("metadata-change", {
        detail: { path, value },
        bubbles: true,
      }),
    );
  }

  /** The key at the end of the path, e.g. "name" for "credit/name" */
  private get key() {
    return this.path.split("/").at(-1) as string;
  }

  /** Whether the displayed value comes from an environment variable */
  private get environmentValue() {
    return (
      this.schema.$edahaField?.envValue !== undefined &&
      this.rawValue === undefined
    );
  }

  /** The label shown */
  private get fieldTitle() {
    return this.label ?? fieldLabel(this.key, this.schema);
  }

  /** Render the description, extra information and problems shown above the input, linked to it by id */
  private renderNotes(id: string) {
    const description = fieldDescription(this.schema);
    const info = this.schema.$edahaField?.info;
    const descriptionMarkup = description
      ? unsafeHTML(fieldMarkup(description, true))
      : nothing;
    const infoMarkup = info ? unsafeHTML(fieldMarkup(info, true)) : nothing;
    const problems = problemsAt(this.problems, this.path);
    return html`${
      description
        ? html`<div class="metadata-description" id="${id}-description">
            ${descriptionMarkup}
          </div>`
        : nothing
    }${
      info
        ? html`<div class="metadata-info" id="${id}-info">${infoMarkup}</div>`
        : nothing
    }${
      problems.length
        ? html`<ul class="metadata-problems" id="${id}-problems">
            ${problems.map(
              (problem) =>
                html`<li class=${problem.level}>
                  ${fieldText(this.fieldTitle)} ${problem.message}
                </li>`,
            )}
          </ul>`
        : nothing
    }`;
  }

  /** The ids of the notes an input is described by */
  private describedBy(id: string) {
    return [
      fieldDescription(this.schema) && `${id}-description`,
      this.schema.$edahaField?.info && `${id}-info`,
      problemsAt(this.problems, this.path).length && `${id}-problems`,
    ]
      .filter(Boolean)
      .join(" ");
  }

  /** Render a child field for a map's property or a list's item */
  private renderChild(
    path: string,
    schema: MetadataSchema,
    value: unknown,
    options: { label?: string; required?: boolean; rawValue?: unknown } = {},
  ) {
    return html`<edaha-metadata-field
      path=${path}
      .label=${options.label}
      .schema=${schema}
      .value=${value}
      .rawValue=${options.rawValue}
      .problems=${this.problems}
      .hiddenFields=${this.hiddenFields}
      ?required=${options.required ?? false}
      .chooseFile=${this.chooseFile}
      .fileUrl=${this.fileUrl}
    ></edaha-metadata-field>`;
  }

  /** Render a map of fields as a group */
  private renderObject(id: string) {
    const value = (this.value ?? {}) as Record<string, unknown>;
    const raw = (this.rawValue ?? {}) as Record<string, unknown>;
    return html`<fieldset
      class="metadata-group"
      aria-describedby=${this.describedBy(id) || nothing}
    >
      <legend>${unsafeHTML(fieldMarkup(this.fieldTitle))}</legend>
      ${this.renderNotes(id)}
      ${Object.entries(
        // Maps always have properties (see parseMetadata)
        this.schema.properties as Record<string, MetadataSchema>,
      )
        .filter(
          ([name]) =>
            !this.hiddenFields.has(`${this.path}/${name}`.replaceAll("/", ".")),
        )
        .map(([name, schema]) =>
          this.renderChild(`${this.path}/${name}`, schema, value[name], {
            required: this.schema.required?.includes(name) ?? false,
            rawValue: raw[name],
          }),
        )}
    </fieldset>`;
  }

  /** Render a list of fields, with Delete buttons and an Add button */
  private renderList(id: string) {
    const items = Array.isArray(this.value) ? (this.value as unknown[]) : [];
    const rawItems = Array.isArray(this.rawValue) ? this.rawValue : items;
    const max = this.schema.maxItems as number | undefined;
    const visibleCount = items.filter(
      (_, index) =>
        !this.hiddenFields.has(`${this.path}/${index}`.replaceAll("/", ".")),
    ).length;
    const full = max !== undefined && visibleCount >= max;
    return html`<fieldset
      class="metadata-group metadata-list"
      aria-describedby=${this.describedBy(id) || nothing}
    >
      <legend>${unsafeHTML(fieldMarkup(this.fieldTitle))}</legend>
      ${this.renderNotes(id)}
      ${items.map((item, i) =>
        this.hiddenFields.has(`${this.path}/${i}`.replaceAll("/", "."))
          ? nothing
          : html`<div class="metadata-item">
              ${this.renderChild(
                `${this.path}/${i}`,
                this.schema.items as MetadataSchema,
                item,
                { label: `${this.fieldTitle} ${i + 1}`, rawValue: rawItems[i] },
              )}
              <button
                type="button"
                class="btn btn-delete"
                @click=${() =>
                  this.change(
                    this.path,
                    rawItems.filter((_, index) => index !== i),
                  )}
              >
                Delete${hidden(` ${fieldText(this.fieldTitle)} ${i + 1}`)}
              </button>
            </div>`,
      )}
      <button
        type="button"
        class="btn btn-add"
        ?disabled=${full}
        @click=${() => this.change(this.path, [...rawItems, undefined])}
      >
        Add${hidden(` to ${fieldText(this.fieldTitle)}`)}
      </button>
    </fieldset>`;
  }

  /** Render a select: a dropdown, a list (`list: true`), and choosing several for a whole list (`multiple: true`) */
  private renderSelect(id: string, kind: FieldKind) {
    const options = fieldOptions(this.schema.$edahaField as never);
    const choices = fieldChoices(this.schema);
    const multiple = options.multiple === true;
    // A "none" choice ("—") for one value, unless a choice with an empty value is the "none" choice
    const blank = !multiple && !choices.some((choice) => choice.value === "");
    const selected = multiple
      ? ((this.value as unknown[] | undefined) ?? []).map(String)
      : [String(this.value ?? "")];
    return html`<select
      id=${id}
      ?multiple=${multiple}
      ?disabled=${this.environmentValue}
      size=${options.list === true ? choices.length + (blank ? 1 : 0) : nothing}
      ?required=${this.required}
      aria-invalid=${problemsAt(this.problems, this.path).length ? "true" : "false"}
      aria-describedby=${this.describedBy(id) || nothing}
      @change=${(event: Event) => {
        const select = event.target as HTMLSelectElement;
        const values = [...select.selectedOptions].map(
          (option) => choices[Number(option.dataset.index)]?.value ?? undefined,
        );
        this.change(
          this.path,
          multiple ? values : (values[0] ?? inputValue(kind, "")),
        );
      }}
    >
      ${blank ? html`<option value="">—</option>` : nothing}
      ${choices.map(
        (choice, i) =>
          html`<option
            data-index=${i}
            value=${String(choice.value)}
            ?selected=${selected.includes(String(choice.value))}
          >
            ${choice.title ?? String(choice.value)}
          </option>`,
      )}
    </select>`;
  }

  /** Render radio buttons, each with its own description */
  private renderRadio(id: string) {
    return html`<fieldset
      class="metadata-radio"
      ?disabled=${this.environmentValue}
      aria-describedby=${this.describedBy(id) || nothing}
    >
      <legend>${unsafeHTML(fieldMarkup(this.fieldTitle))}</legend>
      ${this.renderNotes(id)}
      ${fieldChoices(this.schema).map(
        (choice, i) =>
          html`<label class="metadata-choice">
            <input
              type="radio"
              name=${id}
              .checked=${live(this.value === choice.value)}
              ?required=${this.required}
              aria-describedby=${choice.description ? `${id}-${i}` : nothing}
              @change=${() => this.change(this.path, choice.value)}
            />
            ${choice.title ?? String(choice.value)}
            ${
              choice.description
                ? html`<small id="${id}-${i}">${choice.description}</small>`
                : nothing
            }
          </label>`,
      )}
    </fieldset>`;
  }

  /** Let the user choose a file, or upload one, in the file browser (showing the kind the field accepts), and set the value to it */
  private async chooseExisting() {
    const file = await this.chooseFile?.(
      acceptedKind(inputAttributes(this.schema).accept),
    );
    if (file) this.change(this.path, file.url);
  }

  /**
   * Render a file field: the file's name (linked) with a button that clears it, and a button opening the file browser
   * to choose a file or upload one.
   */
  private renderFile(id: string) {
    const name = typeof this.value === "string" ? this.value : "";
    const url = name ? this.fileUrl?.(name) : undefined;
    return html`${
      name
        ? html`<p class="metadata-file">
            ${url ? html`<a href=${url} target="_blank">${name}</a>` : name}
            <button
              type="button"
              class="btn btn-clear"
              ?disabled=${this.environmentValue}
              @click=${() => this.change(this.path, undefined)}
            >
              Clear${hidden(` ${fieldText(this.fieldTitle)}`)}
            </button>
          </p>`
        : nothing
    }${
      this.chooseFile
        ? html`<button
            type="button"
            id=${id}
            class="btn btn-choose-file"
            ?disabled=${this.environmentValue}
            aria-describedby=${this.describedBy(id) || nothing}
            @click=${() => void this.chooseExisting()}
          >
            ${icon("folder_open")} Choose or upload
            file${hidden(` for ${fieldText(this.fieldTitle)}`)}
          </button>`
        : nothing
    }`;
  }

  /** Render the input for a single value's field kind (the other kinds are an `<input>` of the same type) */
  private renderInput(id: string, kind: FieldKind) {
    const invalid = problemsAt(this.problems, this.path).length
      ? "true"
      : "false";
    const describedBy = this.describedBy(id) || nothing;
    if (kind === "select") return this.renderSelect(id, kind);
    if (kind === "file") return this.renderFile(id);
    if (kind === "checkbox") {
      const { checked, unchecked } = checkboxValues(this.schema);
      return html`<input
        type="checkbox"
        ?disabled=${this.environmentValue}
        role="switch"
        id=${id}
        .checked=${live(this.value === checked)}
        aria-invalid=${invalid}
        aria-describedby=${describedBy}
        @change=${(event: Event) =>
          this.change(
            this.path,
            (event.target as HTMLInputElement).checked ? checked : unchecked,
          )}
      />`;
    }
    if (kind === "color")
      return html`<input
        type="color"
        ?disabled=${this.environmentValue}
        id=${id}
        aria-invalid=${invalid}
        aria-describedby=${describedBy}
        .value=${live(colourInputValue(this.value))}
        @input=${(event: Event) =>
          this.change(
            this.path,
            colourValue((event.target as HTMLInputElement).value, this.value),
          )}
      />`;
    const attributes = inputAttributes(this.schema);
    const onInput = (event: Event) =>
      this.change(
        this.path,
        inputValue(
          kind,
          (event.target as HTMLInputElement | HTMLTextAreaElement).value,
        ),
      );
    if (kind === "textarea")
      return html`<textarea
        id=${id}
        rows=${attributes.rows ?? 3}
        ?readonly=${this.environmentValue}
        minlength=${attributes.minlength ?? nothing}
        maxlength=${attributes.maxlength ?? nothing}
        placeholder=${attributes.placeholder ?? nothing}
        ?required=${this.required}
        aria-invalid=${invalid}
        aria-describedby=${describedBy}
        .value=${live(String(this.value ?? ""))}
        @input=${onInput}
      ></textarea>`;
    return html`<input
      type=${kind}
      id=${id}
      ?readonly=${this.environmentValue}
      min=${attributes.min ?? nothing}
      max=${attributes.max ?? nothing}
      step=${attributes.step ?? nothing}
      minlength=${attributes.minlength ?? nothing}
      maxlength=${attributes.maxlength ?? nothing}
      pattern=${attributes.pattern ?? nothing}
      placeholder=${attributes.placeholder ?? nothing}
      ?required=${this.required}
      aria-invalid=${invalid}
      aria-describedby=${describedBy}
      .value=${live(String(this.value ?? ""))}
      @input=${onInput}
    />`;
  }

  override render() {
    if (this.schema.$edahaField?.sensitive === true) return nothing;
    const id = pathId(this.path);
    const kind = editorKind(this.schema);
    const blur = () =>
      this.dispatchEvent(
        new CustomEvent<string>("metadata-blur", {
          detail: this.path,
          bubbles: true,
        }),
      );
    // Focus leaving this field (not moving inside it) checks it
    const onFocusOut = (event: FocusEvent) => {
      if (!this.contains(event.relatedTarget as Node | null)) blur();
    };
    if (kind === "object")
      return html`<div @focusout=${onFocusOut}>${this.renderObject(id)}</div>`;
    if (kind === "list")
      return html`<div @focusout=${onFocusOut}>${this.renderList(id)}</div>`;
    if (kind === "radio")
      return html`<div @focusout=${onFocusOut}>${this.renderRadio(id)}</div>`;
    // A file field's button is named by its own text, which a label would replace
    const label = html`<label for=${kind === "file" ? nothing : id}
      >${unsafeHTML(fieldMarkup(this.fieldTitle))}${
        this.required
          ? html`<span class="required" aria-hidden="true"> *</span>`
          : nothing
      }</label
    >`;
    // A checkbox comes before its label (on its left in left-to-right text), with its notes below
    if (kind === "checkbox")
      return html`<div
        class="metadata-field metadata-checkbox"
        @focusout=${onFocusOut}
      >
        <div class="metadata-check">${this.renderInput(id, kind)} ${label}</div>
        ${this.renderNotes(id)}
      </div>`;
    return html`<div class="metadata-field" @focusout=${onFocusOut}>
      ${label} ${this.renderNotes(id)} ${this.renderInput(id, kind)}
    </div>`;
  }
}

defineElement("edaha-metadata-field", EdahaMetadataField);
