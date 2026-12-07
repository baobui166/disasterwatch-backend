// Must stay the first import: modules are evaluated in import order, and the
// auth config reads its env vars as soon as it loads.
import "dotenv/config";
import http from "node:http";

import "./dbs/init.mongodb.ts";
import "./model/index.ts";
import app from "./app.ts";

const PORT = process.env.PORT || 5500;

const server = http.createServer(app);

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
