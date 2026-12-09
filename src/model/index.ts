// Requiring every model here (and requiring this file once at startup)
// guarantees they're all registered with Mongoose regardless of which
// route/service happens to touch them first -- otherwise `.populate()`
// on a model nothing has required yet throws MissingSchemaError.
import "./user.model.ts";
import "./keyToken.model.ts";
import "./disasterEvent.model.ts";
import "./syncStatus.model.ts";
import "./helpRequest.model.ts";
import "./team.model.ts";
