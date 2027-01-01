export const DEFAULT_EDITOR_CONTENT = `# Welcome to Bakrac

GET /

GET _cat/indices?v

GET _search
{
  "query": {
    "match_all": {}
  }
}
`;

export const UNTITLED_TAB = "Untitled 1";
