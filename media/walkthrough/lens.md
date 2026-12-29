## Data Lens

Agents usually read a data file whole, or write a script to read it. Data Lens gives them a handle instead: the agent asks
exact questions (counts, sums, group-by, filters) and the answer comes back computed over every row.

- Works on CSV, TSV, JSON and JSONL, and on many files with the same columns as one table.
- Runs on your machine: `npx -y @jdogo/mcp-proxy lens --root <this folder>`. Nothing is uploaded.
- Turn it off per workspace with **JDogo: Turn Data Lens on or off**.

Try asking: *"Using Data Lens, how many orders per status are in data/orders.csv?"*
