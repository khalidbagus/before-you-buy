import { BrowserRouter, Route, Routes } from "react-router";
import { RuntimeGate } from "./components/feedback/RuntimeGate";
import { AppShell } from "./components/layout/AppShell";
import { ComparePage } from "./pages/ComparePage";
import { DiscoverPage } from "./pages/DiscoverPage";
import { EcosystemPage } from "./pages/EcosystemPage";
import { GraphExplorerPage } from "./pages/GraphExplorerPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProductDetailPage } from "./pages/ProductDetailPage";
import { RuntimeProvider } from "./state/runtime-context";
import { ScenarioProvider } from "./state/scenario-context";

export function App() {
  return (
    <BrowserRouter>
      <RuntimeProvider>
        <ScenarioProvider>
          <AppShell>
            <RuntimeGate>
              <Routes>
                <Route path="/" element={<DiscoverPage />} />
                <Route path="/compare" element={<ComparePage />} />
                <Route path="/explore" element={<GraphExplorerPage />} />
                <Route path="/setup" element={<EcosystemPage />} />
                <Route path="/products/:productId" element={<ProductDetailPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </RuntimeGate>
          </AppShell>
        </ScenarioProvider>
      </RuntimeProvider>
    </BrowserRouter>
  );
}
