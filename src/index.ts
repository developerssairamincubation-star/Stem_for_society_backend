// Must stay first - Sentry patches http, express and pg as they are required,
// so anything imported above this line goes uninstrumented.
import "./instrument";
import { app } from "./app";

const port = process.env.PORT || 8000;

app.listen(port, () => {
  console.log(`Server is firing at http://localhost:${port}`);
});
