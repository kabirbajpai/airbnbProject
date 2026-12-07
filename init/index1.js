
const mongoose = require("mongoose");
const initData = require("./data.js");
const Listing = require("../models/listing");

async function main() {
    await mongoose.connect("mongodb+srv://ankushboi890_db_user:cr7lm10nj@cluster0.mfkykoi.mongodb.net/wanderlust");
    console.log("Connected to DB");
}

async function initDb() {
    await Listing.deleteMany({});

    initData.data = initData.data.map((obj) => ({
        ...obj,
        owner: "698d978fabdc865a8c294f42"
    }));

    await Listing.insertMany(initData.data);

    console.log("Data was initialized");
}

async function start() {
    try {
        await main();
        await initDb();
    } catch (err) {
        console.log(err);
    } finally {
        await mongoose.connection.close();
    }
}

start();
