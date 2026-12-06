require("dotenv").config();
const mongoose = require("mongoose");
const user = require("../models/user.js");

async function run() {
    const username = process.argv[2];
    if (!username) {
        console.error("Usage: node init/makeAdmin.js <username>");
        process.exit(1);
    }

    const dbUrl = process.env.ATLASDB_URL;
    if (!dbUrl) {
        console.error("ATLASDB_URL is not configured in .env");
        process.exit(1);
    }

    await mongoose.connect(dbUrl);
    const updated = await user.findOneAndUpdate(
        { username },
        { role: "admin" },
        { new: true }
    );

    if (!updated) {
        console.error(`User "${username}" not found.`);
        await mongoose.disconnect();
        process.exit(1);
    }

    console.log(`Success: "${updated.username}" is now an admin.`);
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
