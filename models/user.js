const mongoose = require("mongoose");
const schema = mongoose.Schema;
const plm = require("passport-local-mongoose");
const passportLocalMongoose = plm.default || plm;



const userSchema = new schema({
    email:{
        type:String,
        required:true 
    },
    role: {
        type: String,
        enum: ["user", "admin"],
        default: "user"
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
})


userSchema.plugin(passportLocalMongoose);

const user = mongoose.model("user",userSchema);
module.exports=user;

