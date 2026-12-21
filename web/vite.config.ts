import { defineConfig } from "vite";

// Only this site's own files may run, and nothing can be submitted elsewhere.
// connect-src stays open to https because users may pick their own RPC endpoint.
const csp = [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src data:", "font-src 'self'",
    "connect-src 'self' https: http://127.0.0.1:* http://localhost:*",
    "base-uri 'none'", "form-action 'none'",
].join("; ");

export default defineConfig({
    base: "./", // works from any folder or IPFS gateway
    build: { target: "es2022" },
    plugins: [{
        name: "csp",
        apply: "build", // the dev server needs inline scripts
        transformIndexHtml: () => [{
            tag: "meta", injectTo: "head-prepend",
            attrs: { "http-equiv": "Content-Security-Policy", content: csp },
        }],
    }],
});