import { Router } from "express";
export const router = Router();
router.get("/users", (req, res) => {
    res.send("User created!");
});
//# sourceMappingURL=users.js.map