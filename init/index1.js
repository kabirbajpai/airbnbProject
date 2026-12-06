
const mongoose = require("mongoose");
const initData = require("./data.js");
const Listing = require("../models/listing");

async function main() {
    await mongoose.connect("mongodb://127.0.0.1:27017/wanderlust");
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
