const listing = require("./models/listing.js");
const review = require("./models/review.js");

function isLoggedIn(req, res, next) {
    if (!req.isAuthenticated()) {
        if (req.method === "GET") {
            req.session.returnTo = req.originalUrl;
        }
        req.flash("error", "Please login first");
        return res.redirect("/login");
    }
    next();
}

function savedUrl(req, res, next) {
    if (req.session.returnTo) {
        res.locals.redirectUrl = req.session.returnTo;
    }
    next();
}

async function isOwner(req, res, next) {
    const id = req.params.id;
    const foundListing = await listing.findById(id);

    const isAdminUser = req.user && req.user.role === "admin";
    const isListingOwner = foundListing && foundListing.owner && foundListing.owner.equals(req.user._id);

    if (!foundListing || (!isListingOwner && !isAdminUser)) {
        req.flash("error", "Access denied, only owner or admin has permission to make changes");
        return res.redirect("/listings/" + id);
    }
    next();
}

async function isAuthor(req, res, next) {
    const { reviewId, id } = req.params;
    const foundReview = await review.findById(reviewId);

    const isAdminUser = req.user && req.user.role === "admin";
    const isReviewAuthor = foundReview && foundReview.author && foundReview.author.equals(req.user._id);

    if (!foundReview || (!isReviewAuthor && !isAdminUser)) {
        req.flash("error", "Access denied, only author or admin can delete this review");
        return res.redirect(`/listings/${id}`);
    }
    next();
}

function isAdmin(req, res, next) {
    if (!req.isAuthenticated()) {
        req.session.returnTo = req.originalUrl;
        req.flash("error", "Please login as an admin first");
        return res.redirect("/login");
    }
    if (!req.user || req.user.role !== "admin") {
        req.flash("error", "Access denied: Admin privileges required");
        return res.redirect("/listings");
    }
    next();
}

module.exports = {
    isLoggedIn,
    savedUrl,
    isOwner,
    isAuthor,
    isAdmin
};
