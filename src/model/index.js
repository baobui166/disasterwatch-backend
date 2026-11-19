"use strict";

// Requiring every model here (and requiring this file once at startup)
// guarantees they're all registered with Mongoose regardless of which
// route/service happens to touch them first -- otherwise `.populate()`
// on a model nothing has required yet throws MissingSchemaError.
require("./user.model");
require("./keyToken.model");
