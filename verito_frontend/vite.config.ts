import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // VITE_* values from the environment or the .env files (the same ones the app sees).
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };

  // On Vercel a missing API address would build a site that silently calls localhost.
  if (process.env.VERCEL && !env.VITE_API_BASE_URL) {
    throw new Error(
      "VITE_API_BASE_URL is not set. Add it in Vercel → Project → Settings → Environment Variables, " +
        "e.g. https://<your-api>.fastapicloud.dev/api",
    );
  }

  return {
    plugins: [
      tanstackStart({
        server: { entry: "server" },
      }),
      // Nitro packages the server for the hosting platform. On Vercel it detects the
      // environment and writes .vercel/output (preset "vercel"); locally it builds a Node server.
      nitro(),
      react(),
      tailwindcss(),
    ],
    resolve: {
      tsconfigPaths: true,
      dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-start"],
    },
  };
});
