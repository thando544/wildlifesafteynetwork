import express from "express";
import { healthRouter, usersRouter } from "./routes/index.js";
const app = express();
const port = 3000;
app.use("/health", healthRouter);
app.use("/users", usersRouter);
app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port}`);
});
//# sourceMappingURL=server.js.map