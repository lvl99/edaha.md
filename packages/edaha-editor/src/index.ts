// The article editor's public API: start the local editor for an edaha.md site, or create its web app to serve it
// yourself. `edaha editor` (from @lvl99dotcom/edaha.md) uses startEditor.
export {
  createEditorServer,
  EDITOR_HOST,
  EDITOR_PORT,
  EDITOR_PUBLISH_FILE_EXCLUSION_SUPPORTED,
  EDITOR_PUBLISHER_FALLBACKS_SUPPORTED,
  EDITOR_PUBLISHER_POLICY_SUPPORTED,
  startEditor,
  type EditorServer,
  type EditorServerOptions,
} from "./editor/index.ts";
