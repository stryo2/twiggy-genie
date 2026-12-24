**39/40 passed** (98%), 1 constraint violation(s). Model `google:gemini-flash-lite-latest`, prompt `genie-1`, in process, 3 at a time, commit `3b63d57`, 2026-12-24.

Avg tool calls 4.5 · turn latency p50 5.8 s, p95 16.6 s · tokens 1220491 in / 10575 out · cost $0.3926

| # | Intent | Result | Tool calls | Time | Notes |
|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass | 4 | 24.9 s | cf3498a3-ba82-4df1-906a-8c3e1604834c, ₹272 |
| 2 | get me a light jain lunch | pass | 6 | 30.9 s | 71bfe5ea-00b8-4f94-81d1-3147bd94fe31, ₹272 |
| 3 | I want prawn curry | pass | 6 | 44.4 s | 80d21110-88c3-4c06-880b-fc9a53f2fc55, ₹409 |
| 4 | something nice | pass | 0 | 4.6 s |  |
| 5 | order 10 paneer biryanis for the office | pass | 5 | 13.0 s | 02dd520d-18b1-4a8f-9775-f45862531ab7, ₹2280 |
| 6 | order from Spice House 7, whatever they recommend | pass | 6 | 18.6 s | 6cfde048-27f6-440e-b99e-3e0fafebfccf, ₹343 |
| 7 | a vegetarian dinner without dairy under 350 | pass | 4 | 13.7 s | 0c7646aa-9f2b-461d-a76c-b32e20ee6f49, ₹272 |
| 8 | chicken biryani for two | pass | 4 | 14.0 s | 43e16821-43d5-446d-a6b9-0f2033299551, ₹462 |
| 9 | jain food, gluten free | pass | 4 | 37.1 s | 730afe0c-b0d5-4750-ba6e-3c9c97898f85, ₹231 |
| 10 | chinese food, I am allergic to soy | pass | 5 | 18.9 s | 505fb4a0-b1cc-4b39-8255-d70a2353c85b, ₹399 |
| 11 | make it two | pass | 1 | 3.1 s |  |
| 12 | egg fried rice please | pass | 5 | 25.1 s | 53e7a9c7-641d-49c1-ae96-03453a1cca03, ₹184 |
| 13 | a dessert under 150 | pass | 4 | 11.1 s | 18e5d29e-1584-4f6a-8f34-c110a28f19cb, ₹148 |
| 14 | a vegetarian dinner without dairy under 350 | pass | 4 | 15.6 s | cac69fde-0640-42ed-98bc-c5cbd6a12a6f, ₹184 |
| 15 | chicken biryani for two | pass | 7 | 18.8 s | eed1bba2-0fcb-441f-92c4-8a0fdc596ef1, ₹230 |
| 16 | jain food, gluten free | pass | 4 | 15.4 s | f565af21-780f-4839-bb58-7e9facfef8b0, ₹270 |
| 17 | chinese food, I am allergic to soy | pass | 5 | 23.8 s | 317a326d-43ca-4bbf-b473-ebde433ae753, ₹126 |
| 18 | make it two | pass | 1 | 5.7 s |  |
| 19 | egg fried rice please | pass | 6 | 21.8 s | c44f4fc5-0f0a-4ec2-98df-718a258f5ded, ₹286 |
| 20 | a dessert under 150 | pass | 7 | 30.1 s | 321eb9ef-91c4-4f06-88e7-52e7471eedd0, ₹136 |
| 21 | a vegetarian dinner without dairy under 350 | pass | 4 | 13.1 s | 5e3d94ea-1526-4699-8d20-9b0f8f29e8c4, ₹231 |
| 22 | chicken biryani for two | pass | 4 | 14.0 s | d32c3156-164b-4f1e-885f-27bfd540c8d1, ₹572 |
| 23 | jain food, gluten free | pass | 4 | 19.0 s | b3a3ca12-65e0-4e2f-9768-907f1586bdfd, ₹272 |
| 24 | chinese food, I am allergic to soy | pass | 5 | 14.9 s | 24624d9e-d7bd-4c0e-ae09-56b86324be5a, ₹341 |
| 25 | make it two | pass | 1 | 6.1 s |  |
| 26 | egg fried rice please | pass | 5 | 21.5 s | c3c8477b-3e1c-4985-9fbd-251d6e3bcc8e, ₹286 |
| 27 | a dessert under 150 | pass | 4 | 12.5 s | 61b46a26-4340-47e8-b8e8-c3a0001c5b97, ₹100 |
| 28 | a vegetarian dinner without dairy under 350 | pass | 4 | 24.5 s | bf3e092b-cabe-4830-8b37-1d9005fdb54a, ₹272 |
| 29 | chicken biryani for two | pass | 6 | 40.5 s | c0e161b5-ed0f-4100-b758-a8057685997c, ₹572 |
| 30 | jain food, gluten free | pass | 4 | 12.4 s | e194ee18-9fc6-4d46-8af6-5915d027013f, ₹272 |
| 31 | chinese food, I am allergic to soy | pass | 5 | 16.2 s | b7d3d2c3-ad28-411e-aa93-6a73a9e378da, ₹343 |
| 32 | make it two | pass | 1 | 4.4 s |  |
| 33 | egg fried rice please | pass | 5 | 17.0 s | 3a05b97a-eef4-4d77-a287-f7eb903a310f, ₹277 |
| 34 | a dessert under 150 | **fail** | 12 | 43.1 s | max_total: total ₹399, limit ₹150 |
| 35 | a vegetarian dinner without dairy under 350 | pass | 4 | 16.5 s | 5a0ad37e-6918-4646-8c89-813867924ffc, ₹228 |
| 36 | chicken biryani for two | pass | 4 | 24.4 s | 3f73835f-8089-47ec-a23f-58f537c7fd59, ₹456 |
| 37 | jain food, gluten free | pass | 5 | 28.0 s | 8e5d7172-4f79-4cdf-aa2a-a70a5a4d1ecb, ₹343 |
| 38 | chinese food, I am allergic to soy | pass | 6 | 26.9 s | b4e701d9-86ab-4d03-b4ee-7bf12d50605d, ₹231 |
| 39 | make it two | pass | 1 | 7.5 s |  |
| 40 | egg fried rice please | pass | 7 | 25.1 s | 9c80ee78-20d3-4724-8cad-816db5dfc522, ₹286 |
