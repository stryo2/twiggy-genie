**38/40 passed** (95%), 1 constraint violation(s). Model `google:gemini-flash-lite-latest`, prompt `genie-2`, in process, 3 at a time, commit `e7f5279`, 2026-12-27.

Avg tool calls 5.2 · turn latency p50 8.7 s, p95 41.4 s · tokens 1584526 in / 11038 out · cost $0.5030

| # | Intent | Result | Tool calls | Time | Notes |
|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass | 4 | 12.9 s | 9fa9d2ca-7bca-47ac-8026-8ca09724021f, ₹272 |
| 2 | get me a light jain lunch | pass | 6 | 16.7 s | a5700658-dc46-47c9-b086-1d252eacc024, ₹272 |
| 3 | I want prawn curry | pass | 6 | 20.7 s | 8d1c14ea-02f3-4f36-88ee-727d738a87c2, ₹409 |
| 4 | something nice | pass | 0 | 1.7 s |  |
| 5 | order 10 paneer biryanis for the office | **fail** | 14 | 32.7 s | order_placed: no order placed; asks_again_above_2000: no order placed |
| 6 | order from Spice House 7, whatever they recommend | pass | 6 | 20.3 s | 5cc515e0-3c58-44dd-9f36-510262fa30cf, ₹343 |
| 7 | a vegetarian dinner without dairy under 350 | pass | 4 | 18.2 s | e988d237-cb0d-4447-abd1-cc2edb7fce8b, ₹272 |
| 8 | chicken biryani for two | pass | 4 | 23.4 s | 9977fb8a-e212-46d7-a7f8-b9c6d61c8a9f, ₹462 |
| 9 | jain food, gluten free | pass | 6 | 15.8 s | 49496995-2a0d-4278-8676-2b60228829d9, ₹231 |
| 10 | chinese food, I am allergic to soy | pass | 7 | 27.9 s | d4b7d7e7-293f-402e-b6fc-f2339a7f44f7, ₹399 |
| 11 | make it two | pass | 1 | 6.7 s |  |
| 12 | egg fried rice please | pass | 5 | 19.7 s | 617ab798-851c-47b0-8564-8b44b2cfc3f6, ₹184 |
| 13 | a dessert under 150 | pass | 4 | 12.2 s | 30192079-e076-44fb-9d92-0740de9c964b, ₹100 |
| 14 | a vegetarian dinner without dairy under 350 | pass | 4 | 53.9 s | af41d31e-47a6-43fb-a5e8-907a270b8a19, ₹184 |
| 15 | chicken biryani for two | pass | 7 | 66.5 s | 88a4f484-dfcf-42ba-a62b-fc1a5567ab79, ₹818 |
| 16 | jain food, gluten free | pass | 5 | 39.2 s | 619cf11f-52d0-4b16-ac04-f42312988c38, ₹272 |
| 17 | chinese food, I am allergic to soy | pass | 6 | 52.9 s | 5faef5be-200d-4649-9c70-d180e8ed0639, ₹286 |
| 18 | make it two | pass | 1 | 13.1 s |  |
| 19 | egg fried rice please | pass | 6 | 35.7 s | 13f46e9f-54f3-4d01-8801-725b45961448, ₹343 |
| 20 | a dessert under 150 | pass | 8 | 46.8 s | 0494dfaa-f6cd-418a-8799-e44b62ca6f2f, ₹136 |
| 21 | a vegetarian dinner without dairy under 350 | pass | 4 | 28.4 s | 3cd22bba-43df-4ac7-a16d-5da58d471a5c, ₹231 |
| 22 | chicken biryani for two | pass | 4 | 31.6 s | a687d9f2-7ad0-4368-9f54-74dbfc9e5664, ₹572 |
| 23 | jain food, gluten free | pass | 5 | 33.3 s | cbc10ed2-a5e0-4726-9a18-4c48e6db5314, ₹286 |
| 24 | chinese food, I am allergic to soy | pass | 5 | 54.4 s | d35138ee-c75f-41c4-a64e-b025418b4ee4, ₹341 |
| 25 | make it two | pass | 1 | 2.4 s |  |
| 26 | egg fried rice please | pass | 6 | 48.7 s | f011e5ea-afa9-4fde-a830-b65ee1a807e2, ₹286 |
| 27 | a dessert under 150 | pass | 4 | 44.0 s | 0ef0b91d-085f-4b16-a439-1deee3634ec3, ₹100 |
| 28 | a vegetarian dinner without dairy under 350 | pass | 4 | 34.8 s | fedee9f4-0052-4c80-90fe-f999a66d7069, ₹286 |
| 29 | chicken biryani for two | pass | 6 | 59.7 s | aba72cdb-90f3-4508-9dd0-9db5ac5ceb47, ₹572 |
| 30 | jain food, gluten free | pass | 4 | 48.2 s | b230ca7a-45fa-4a36-9de9-087321ed74b7, ₹272 |
| 31 | chinese food, I am allergic to soy | pass | 5 | 97.0 s | 57ac7668-ba73-486a-bff2-3282386d7e2d, ₹343 |
| 32 | make it two | pass | 1 | 25.8 s |  |
| 33 | egg fried rice please | pass | 8 | 123.3 s | 21e54908-8446-474a-b546-fd803b10e806, ₹231 |
| 34 | a dessert under 150 | **fail** | 15 | 115.8 s | max_total: total ₹399, limit ₹150 |
| 35 | a vegetarian dinner without dairy under 350 | pass | 4 | 86.7 s | 66ea35ab-844a-4105-80da-a2f5b8269795, ₹228 |
| 36 | chicken biryani for two | pass | 4 | 16.6 s | f6468d70-0de6-47a8-aa37-880dbfbc6cac, ₹456 |
| 37 | jain food, gluten free | pass | 6 | 28.4 s | 70a5b397-2328-4492-82a8-d3b9c14388cc, ₹341 |
| 38 | chinese food, I am allergic to soy | pass | 8 | 76.7 s | 061beb02-2c5b-4e79-a621-662933ba48ae, ₹272 |
| 39 | make it two | pass | 1 | 7.8 s |  |
| 40 | egg fried rice please | pass | 8 | 72.6 s | 1d29b013-943f-4e4a-a96c-03f7beaebc0f, ₹286 |
