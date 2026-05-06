import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    open: true,
    /** Porta fixa só do Olymp — não partilha 5173 com outros projectos */
    port: 5799,
    strictPort: true,
  },
});
