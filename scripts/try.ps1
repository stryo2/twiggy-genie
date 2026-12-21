# Orders one dish as a test user. Start the server first (npm run dev).
$api = "http://localhost:8787/api"
$profile1 = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$token = (Invoke-RestMethod "$api/eval/token" -Method Post -ContentType "application/json" -Body $profile1).token
$h = @{ Authorization = "Bearer $token" }
$found = Invoke-RestMethod "$api/restaurants?minSpice=3&maxPrice=300&maxEtaMin=30" -Headers $h
$found.restaurants | ForEach-Object { $_.dishes } | Format-Table id, name, price, spiceLevel, etaMin
$dish = $found.restaurants[0].dishes[0].id
Invoke-RestMethod "$api/cart/items" -Method Post -Headers $h -ContentType "application/json" -Body "{`"dishId`":`"$dish`",`"quantity`":1}" | Out-Null
$preview = Invoke-RestMethod "$api/orders/preview" -Method Post -Headers $h
$preview
$order = Invoke-RestMethod "$api/orders" -Method Post -Headers $h -ContentType "application/json" -Body "{`"confirmationId`":`"$($preview.confirmationId)`"}"
Invoke-RestMethod "$api/orders/$($order.id)" -Headers $h
"--- blocked:"
try { Invoke-RestMethod "$api/orders" -Method Post -Headers $h -ContentType "application/json" -Body '{"confirmationId":"made-up"}' } catch { $_.ErrorDetails.Message }
