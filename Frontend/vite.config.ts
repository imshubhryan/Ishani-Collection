import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

function remixiconWoff2Only(): Plugin {
  return {
    name: "remixicon-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("remixicon/fonts/remixicon.css")) {
        return null;
      }
      return {
        code: code.replace(
          /@font-face\s*\{[\s\S]*?\}/,
          `@font-face {\n  font-family: "remixicon";\n  src: url("remixicon.woff2") format("woff2");\n  font-display: swap;\n}`
        ),
        map: null,
      };
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [remixiconWoff2Only(), react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (
              id.includes("/react/") ||
              id.includes("/react-dom/") ||
              id.includes("/react-router")
            ) {
              return "react-vendor";
            }
            if (id.includes("@reduxjs/toolkit") || id.includes("react-redux")) {
              return "redux-vendor";
            }
            if (id.includes("socket.io-client") || id.includes("engine.io-client")) {
              return "socket-vendor";
            }
          }
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:5000",
        changeOrigin: true,
      },
      "/socket.io": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:5000",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
