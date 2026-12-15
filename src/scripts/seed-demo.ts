// Fills a development database with made-up citizens, rescue teams and help
// requests from the last 60 days, so the admin pages (stats, users, teams,
// dispatch board) have something to show:
//   npm run seed:demo            replace the demo data
//   npm run seed:demo -- --reset remove it only
// Only touches its own data: accounts whose email ends in DEMO_DOMAIN, their
// requests, and the teams with the ids in DEMO_TEAMS. Refuses to run with
// NODE_ENV=production.
import "dotenv/config";
import mongoose, { Types } from "mongoose";
import HelpRequestModel, {
  type HelpCategory,
  type RejectReason,
  type RequestStatus,
  type StatusChange,
  type Urgency,
} from "../model/helpRequest.model.ts";
import TeamModel from "../model/team.model.ts";
import UserModel from "../model/user.model.ts";

const DEMO_DOMAIN = "@demo.disasterwatch.vn";
const DAYS = 60;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// The same data on every run.
let seed = 20261211;
const random = () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
  return seed / 2 ** 31;
};
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
const weighted = <T extends string>(weights: Record<T, number>): T => {
  const entries = Object.entries(weights) as [T, number][];
  let left = random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) {
    left -= w;
    if (left <= 0) return key;
  }
  return entries[0][0];
};
// Around `median`, skewed long like real waits.
const wait = (median: number) => median * Math.exp((random() - 0.5) * 1.6);

const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Võ", "Đặng", "Bùi", "Đỗ", "Hồ", "Ngô", "Dương"];
const MIDDLE = ["Văn", "Thị", "Minh", "Quốc", "Thu", "Ngọc", "Hữu", "Thanh", "Đức", "Kim"];
const GIVEN = ["An", "Bình", "Châu", "Dũng", "Giang", "Hà", "Hải", "Hoa", "Hùng", "Khánh", "Lan", "Linh", "Long", "Mai", "Nam", "Nga", "Phúc", "Quân", "Sơn", "Tâm", "Thảo", "Trang", "Tuấn", "Việt", "Yến"];

const ASCII: Record<string, string> = { đ: "d", Đ: "d" };
const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, (c) => ASCII[c])
    .toLowerCase();

// Places along the central coast, where floods hit hardest.
const PLACES: [number, number][] = [
  [16.4637, 107.5909], // Huế
  [16.7463, 107.1856], // Quảng Trị
  [16.0544, 108.2022], // Đà Nẵng
  [15.8801, 108.338], // Hội An
  [15.5736, 108.474], // Tam Kỳ
  [17.4689, 106.6223], // Đồng Hới
];

const DESCRIPTIONS: Record<HelpCategory, string[]> = {
  evacuation: [
    "Nước lên tới ngực, nhà có 2 cụ già và 3 trẻ nhỏ, cần ghe đưa ra ngoài.",
    "Cả xóm bị cô lập, nước còn đang lên, cần người hỗ trợ sơ tán.",
    "Nhà sát sông, đất sạt sau nhà, xin hỗ trợ đưa người đi trú.",
  ],
  food: [
    "Ba ngày nay hết gạo và nước sạch, nhà có 5 người.",
    "Cần mì gói, nước uống cho khoảng 20 hộ trong thôn.",
    "Bếp ngập hết, không nấu được, xin hỗ trợ đồ ăn khô.",
  ],
  medical: [
    "Bà cụ bị tiểu đường hết thuốc, đường vào trạm y tế bị ngập.",
    "Có người bị thương ở chân do tôn đổ, chảy máu nhiều.",
    "Sản phụ sắp sinh, cần xe đưa đi bệnh viện.",
  ],
};

const point = ([lat, lng]: [number, number], spreadKm: number) => ({
  type: "Point" as const,
  coordinates: [
    lng + ((random() - 0.5) * spreadKm) / 55,
    lat + ((random() - 0.5) * spreadKm) / 55,
  ] as [number, number],
});

// Requests sent on a day `ago` days back: a storm about 8 days ago, a second
// rain in the last days.
const perDay = (ago: number) =>
  Math.round(4 + 26 * Math.exp(-(((ago - 8) / 3) ** 2)) + 14 * Math.exp(-(((ago - 1) / 1.5) ** 2)) + random() * 4);

// Teams along the same coast, with fixed ids so a new run finds its own.
// Some overlap (Huế, Đà Nẵng) so the chooser has a choice; one is switched off.
const DEMO_TEAMS: {
  name: string;
  at: [number, number];
  radiusKm: number;
  categories: HelpCategory[];
  active?: boolean;
}[] = [
  { name: "Đội cứu hộ Phú Hội", at: [16.4637, 107.5909], radiusKm: 15, categories: ["evacuation", "medical"] },
  { name: "Đội xuồng Kim Long", at: [16.4586, 107.5531], radiusKm: 10, categories: ["evacuation"] },
  { name: "Chữ thập đỏ Quảng Trị", at: [16.7463, 107.1856], radiusKm: 40, categories: ["food", "medical"] },
  { name: "Đội cứu nạn Đà Nẵng", at: [16.0544, 108.2022], radiusKm: 30, categories: ["evacuation", "medical"] },
  { name: "Bếp ăn thiện nguyện Hải Châu", at: [16.0678, 108.2208], radiusKm: 20, categories: ["food"] },
  { name: "Đội tình nguyện Hội An", at: [15.8801, 108.338], radiusKm: 25, categories: ["evacuation", "food"] },
  { name: "Trạm y tế lưu động Tam Kỳ", at: [15.5736, 108.474], radiusKm: 35, categories: ["medical"] },
  { name: "Đội cứu hộ Đồng Hới", at: [17.4689, 106.6223], radiusKm: 50, categories: ["evacuation", "food", "medical"] },
  { name: "Đội xuồng Lệ Thủy", at: [17.2167, 106.7997], radiusKm: 30, categories: ["evacuation"], active: false },
];
const teamId = (i: number) => new Types.ObjectId((0xde_0000 + i).toString(16).padStart(24, "0"));
const DEMO_TEAM_IDS = DEMO_TEAMS.map((_, i) => teamId(i));

const km = ([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]) => {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(a));
};

interface DemoUser {
  _id: Types.ObjectId;
  name: string;
  phone: string;
  open: number;
}

const removeDemo = async () => {
  const users = await UserModel.find({ email: { $regex: `${DEMO_DOMAIN.replace(/\./g, "\\.")}$` } }, { _id: 1 }).lean();
  const ids = users.map((u) => u._id);
  const requests = await HelpRequestModel.deleteMany({ userId: { $in: ids } });
  await UserModel.deleteMany({ _id: { $in: ids } });
  // A team a real request still points at stays, as teams are never deleted
  // under a request; the next run updates it in place.
  const kept = await HelpRequestModel.distinct("teamId", { teamId: { $in: DEMO_TEAM_IDS } });
  const teams = await TeamModel.deleteMany({ _id: { $in: DEMO_TEAM_IDS, $nin: kept } });
  return { users: ids.length, requests: requests.deletedCount, teams: teams.deletedCount };
};

const seedDemo = async () => {
  const now = Date.now();
  const admin = await UserModel.findOne({ role: "admin" }, { _id: 1 }).lean();
  const adminId = admin?._id ?? new Types.ObjectId();

  const people: DemoUser[] = [];
  const names = new Set<string>();
  while (people.length < 60) {
    const name = `${pick(FAMILY)} ${pick(MIDDLE)} ${pick(GIVEN)}`;
    if (names.has(name)) continue;
    names.add(name);
    people.push({ _id: new Types.ObjectId(), name, phone: `09${String(Math.floor(random() * 1e8)).padStart(8, "0")}`, open: 0 });
  }
  await TeamModel.bulkWrite(
    DEMO_TEAMS.map((team, i) => {
      const createdAt = new Date(now - (DAYS + 10 + i) * DAY);
      return {
        updateOne: {
          filter: { _id: teamId(i) },
          update: {
            $set: {
              name: team.name,
              leaderPhone: `09${String(10_000_000 + i * 1_234_567).slice(0, 8)}`,
              base: { type: "Point", coordinates: [team.at[1], team.at[0]] },
              radiusKm: team.radiusKm,
              categories: team.categories,
              active: team.active ?? true,
              createdBy: adminId,
              createdAt,
              updatedAt: createdAt,
            },
          },
          upsert: true,
        },
      };
    }),
    { timestamps: false },
  );
  // The nearest active team that covers the place and the need; for a request
  // still being helped, only a team with no other one (one at a time).
  const busy = new Set<number>();
  const teamFor = (location: { coordinates: [number, number] }, category: HelpCategory, open: boolean) => {
    let best = -1;
    let bestKm = Infinity;
    DEMO_TEAMS.forEach((team, i) => {
      if (team.active === false || !team.categories.includes(category) || (open && busy.has(i))) return;
      const d = km(location.coordinates, [team.at[1], team.at[0]]);
      if (d <= team.radiusKm && d < bestKm) [best, bestKm] = [i, d];
    });
    if (best >= 0 && open) busy.add(best);
    return best;
  };

  // Two who send made-up requests, one of them blocked already.
  const spammers = people.slice(0, 2);

  await UserModel.insertMany(
    people.map((p, i) => ({
      _id: p._id,
      name: p.name,
      email: `${slug(p.name).replace(/\s+/g, ".")}.${i}${DEMO_DOMAIN}`,
      phone: i % 9 === 4 ? "" : p.phone,
      passwordHash: "demo-account-cannot-sign-in",
      isBanned: i === 1,
      lastLoginAt: new Date(now - random() * (i < 50 ? 2 : 10) * DAY),
      createdAt: new Date(now - (DAYS + random() * 60) * DAY),
    })),
  );

  const requests = [];
  for (let ago = DAYS - 1; ago >= 0; ago -= 1) {
    const count = perDay(ago);
    for (let n = 0; n < count; n += 1) {
      // Today's requests only up to now; more by day than at night.
      const dayStart = now - (ago + 1) * DAY;
      let createdAt = dayStart + (0.25 + 0.75 * random()) * DAY;
      if (createdAt > now - 5 * MINUTE) createdAt = now - random() * 20 * HOUR - 5 * MINUTE;

      const spam = random() < 0.04;
      const sender = spam ? pick(spammers) : pick(people.slice(2));
      const category = weighted<HelpCategory>({ evacuation: 45, food: 35, medical: 20 });
      const urgency = weighted<Urgency>({ high: 30, medium: 45, low: 25 });
      const place = pick(PLACES);
      const location = point(place, 30);

      const history: StatusChange[] = [{ status: "pending", by: sender._id, at: new Date(createdAt) }];
      let status: RequestStatus = "pending";
      let rejectReason: RejectReason | null = null;
      const fate = random();
      const decideAt = createdAt + wait(spam ? 20 * MINUTE : 12 * MINUTE);
      // Some of the last day and a half are still waiting or being helped.
      const fresh = now - createdAt < 36 * HOUR;

      if (decideAt < now && !(fresh && random() < 0.3)) {
        if (spam || fate < 0.08) {
          status = "rejected";
          rejectReason = spam
            ? "incorrect"
            : weighted<RejectReason>({ duplicate: 45, unreachable: 25, out_of_area: 15, helped_elsewhere: 10, incorrect: 5 });
          history.push({ status, by: adminId, reason: rejectReason, at: new Date(decideAt) });
        } else if (fate < 0.12) {
          status = "cancelled";
          history.push({ status, by: sender._id, at: new Date(Math.min(now, createdAt + wait(40 * MINUTE))) });
        } else {
          status = "verified";
          history.push({ status, by: adminId, at: new Date(decideAt) });
          const doneAt = decideAt + wait(3.5 * HOUR);
          if (doneAt < now && !(fresh && random() < 0.45)) {
            status = "completed";
            history.push({ status, by: adminId, at: new Date(doneAt) });
          }
        }
      }

      // At most 5 open requests an account, as the API allows.
      if (status === "pending" || status === "verified") {
        if (sender.open >= 5) continue;
        sender.open += 1;
      }

      // Most verified requests went to a team, assigned on verifying.
      const verifiedAt = history.find((h) => h.status === "verified")?.at;
      const team = verifiedAt && random() < 0.85 ? teamFor(location, category, status === "verified") : -1;

      requests.push({
        userId: sender._id,
        category,
        urgency,
        description: pick(DESCRIPTIONS[category]),
        contactName: sender.name,
        contactPhone: sender.phone,
        location,
        publicLocation: point([location.coordinates[1], location.coordinates[0]], 0.8),
        status,
        rejectReason,
        teamId: team >= 0 ? teamId(team) : null,
        assignedBy: team >= 0 ? adminId : null,
        assignedAt: team >= 0 ? verifiedAt : null,
        statusHistory: history,
        createdAt: new Date(createdAt),
        updatedAt: history.at(-1)!.at,
      });
    }
  }
  await HelpRequestModel.insertMany(requests, { timestamps: false });
  return { users: people.length, requests: requests.length, teams: DEMO_TEAMS.length };
};

if (process.env.NODE_ENV === "production") {
  console.error("seed:demo is for development databases only.");
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI ?? "");
  const removed = await removeDemo();
  console.log(
    `Removed ${removed.users} demo accounts, ${removed.requests} of their requests and ${removed.teams} demo teams.`,
  );
  if (!process.argv.includes("--reset")) {
    const added = await seedDemo();
    console.log(
      `Added ${added.users} demo accounts, ${added.teams} teams and ${added.requests} requests from the last ${DAYS} days.`,
    );
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
