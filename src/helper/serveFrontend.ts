import path from "node:path";
import express, { type Router } from "express";

const NO_CACHE = "no-cache";

// Serves the built frontend from this server, for hosts that run the whole app
// as one service at one address (Render, docs/DEPLOY-RENDER.md). The page and
// the API then share that address, so the sign-in cookies (SameSite=strict)
// keep working, as they do behind nginx in docker-compose (../frontend/nginx.conf).
// Mounted after the API routes: it only answers what they left.
export const serveFrontend = (dir: string): Router => {
  const router = express.Router();

  // Vite names these after their content, so a new build gets new names and a
  // year of caching is safe. One that is gone is a 404: index.html in its
  // place would be run as a script.
  router.use(
    "/assets",
    express.static(path.join(dir, "assets"), {
      immutable: true,
      maxAge: "1y",
      fallthrough: false,
    }),
  );

  // index.html, the service worker, the manifest and the icons: the browser
  // asks again each time, so a new release reaches people.
  router.use(
    express.static(dir, {
      setHeaders: (res) => res.setHeader("Cache-Control", NO_CACHE),
    }),
  );

  // Any other page, opened directly or reloaded: the app routes it in the
  // browser. Not for the API, whose misses stay JSON 404s.
  router.use((req, res, next) => {
    const isPageVisit =
      (req.method === "GET" || req.method === "HEAD") &&
      req.path !== "/api" &&
      !req.path.startsWith("/api/") &&
      req.accepts(["html", "json"]) === "html";
    if (!isPageVisit) return next();
    res.setHeader("Cache-Control", NO_CACHE);
    res.sendFile(path.join(dir, "index.html"));
  });

  return router;
};
