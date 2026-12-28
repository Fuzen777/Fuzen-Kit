import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Puts the script and styles in the page itself: the setup program carries it as one file. */
function onePage(): Plugin {
  return {
    name: "one-page",
    enforce: "post",
    generateBundle(_, bundle) {
      const page = bundle["index.html"];
      if (page?.type !== "asset") throw new Error("The setup page wasn't built");
      let html = String(page.source);
      for (const [name, file] of Object.entries(bundle)) {
        if (file === page) continue;
        delete bundle[name];
        if (file.type === "chunk") {
          const code = file.code.trim().replaceAll("</script", "<\\/script");
          html = html
            .replace(/\s*<script type="module"[^>]*><\/script>/, "")
            .replace("</body>", () => `<script type="module">${code}</script>\n  </body>`);
        } else {
          html = html.replace(/\s*<link rel="stylesheet"[^>]*>/, () => `\n    <style>${String(file.source).trim()}</style>`);
        }
      }
      page.source = html.replaceAll("\r\n", "\n");
    },
  };
}

/** The setup window's page (`crates/fuzen-installer/ui`), committed so that Cargo alone can build the program. */
export default defineConfig({
  root: "crates/fuzen-installer/ui",
  plugins: [react(), onePage()],
  build: {
    outDir: "../ui-dist",
    emptyOutDir: true,
    target: "chrome120",
    modulePreload: false,
  },
});
