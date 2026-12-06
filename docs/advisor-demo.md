# Ask BeforeYouBuy — Demo & Judge Walkthrough (M7)

## 1. Feature-Eligible Commercial Comparison
1. Open `/compare?products=prod-comm-ring-indoor-cam-2nd-gen,prod-comm-tapo-c120,prod-comm-eufycam-s330-addon&horizon=36&catalog=commercial`.
2. Select **Local storage only** (`storagePreference = "local"`).
3. Ring Indoor Cam (2nd Gen) is excluded from feature-eligible ranking (no microSD slot), and TP-Link Tapo C120 ($116.98 over 36m) ranks #1 ahead of eufyCam S330 + HomeBase 3 ($369.98).
4. Click **"Why is #1 cheapest?"** in the **Ask BeforeYouBuy** panel to inspect the graph-grounded breakdown and source IDs.

## 2. Counterfactual Setup Preview
1. In the **What if setup** dropdown, select **Existing eufy HomeBase 3 Owner** (`setup-comm-existing-homebase3`) and click **Preview**.
2. Observe the `$149.99` savings on eufyCam S330 Add-on (`$369.98 -> $219.99`) and `already_configured` Ethernet readiness.

## 3. Stale-Answer Invalidation
1. Switch the horizon from `36m` to `12m`.
2. Observe the amber stale-answer banner prompting a one-click refresh so stale figures are never mistaken for current results.
