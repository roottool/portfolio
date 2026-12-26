import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
	site: "https://portfolio-6od.pages.dev",
	output: "static",
	image: {
		domains: ["shared.fastly.steamstatic.com"],
	},
	vite: {
		plugins: [tailwindcss()],
		resolve: {
			tsconfigPaths: true,
		},
	},
});
