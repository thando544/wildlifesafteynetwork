import express from "express";
const app = express();
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Wildlife network is running on http://localhost:${PORT}`);
});
//# sourceMappingURL=server.js.map