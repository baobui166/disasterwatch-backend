// How many characters each kind of text field takes. Shared by the API's
// validation and the models, and mirrored by the app's inputs: change them
// together.
const LIMITS = {
  PERSON_NAME: 50,
  EMAIL: 254,
  PHONE: 20,
  // A help request's description (what happened, who is there).
  DESCRIPTION: 1000,
  // A coordinator's internal note on a request.
  NOTE: 500,
  TEAM_NAME: 80,
} as const;

export default LIMITS;
