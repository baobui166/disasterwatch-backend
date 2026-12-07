import UserModel from "../user.model.ts";

// Moves the accounts stored with the old field names (user_email,
// user_password, user_status...) to project-spec section 8.1 (email,
// passwordHash, isBanned, role...). Safe to run twice: it only touches
// accounts that still have the old names. Run by scripts/migrate-users.ts.
export async function migrateUsers(): Promise<number> {
  const users = UserModel.collection;
  // The old unique index on user_email must go first: once the field is
  // gone, every migrated account would count as the same empty email.
  if ((await users.indexes()).some((index) => index.name === "user_email_1")) {
    await users.dropIndex("user_email_1");
  }
  const { modifiedCount } = await users.updateMany({ user_email: { $exists: true } }, [
    {
      $set: {
        email: "$user_email",
        passwordHash: "$user_password",
        name: { $ifNull: ["$user_name", ""] },
        phone: { $ifNull: ["$user_phone", ""] },
        lastLoginAt: { $ifNull: ["$user_lastLoginAt", null] },
        isBanned: { $eq: ["$user_status", "blocked"] },
        role: { $ifNull: ["$role", "citizen"] },
      },
    },
    {
      $unset: [
        "user_email",
        "user_password",
        "user_name",
        "user_phone",
        "user_lastLoginAt",
        "user_status",
        "user_avatar",
      ],
    },
  ]);
  // The unique index on `email`, which the old documents kept from building.
  await UserModel.syncIndexes();
  return modifiedCount;
}
