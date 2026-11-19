require("dotenv").config();
const http = require("http");

require("./src/dbs/init.mongodb");
require("./src/model");
const app = require("./src/app");

const PORT = process.env.PORT || 5500;

const server = http.createServer(app);

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
