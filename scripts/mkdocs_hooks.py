"""MkDocs hook: expand the {{APP_URL}} token in Markdown to the editor URL."""


def on_page_markdown(markdown, page, config, files):
    extra = config.get("extra") or {}
    app_url = str(extra.get("app_url") or "https://b1aza.github.io/myog-patterns-editor/")
    if not app_url.endswith("/"):
        app_url += "/"
    return (markdown or "").replace("{{APP_URL}}", app_url)
