import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider } from "./context/AuthContext";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import ContratoPage from "./pages/ContratoPage";
import EstadisticasPage from "./pages/EstadisticasPage";
import AdminAuditPage from "./pages/AdminAuditPage";
import AdminCorpusPage from "./pages/AdminCorpusPage";
import AdminUsuariosPage from "./pages/AdminUsuariosPage";
import AdminParametrosPage from "./pages/AdminParametrosPage";
import AdminEvaluacionPage from "./pages/AdminEvaluacionPage";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/contratos/:id" element={<ContratoPage />} />
              <Route path="/estadisticas" element={<EstadisticasPage />} />
            </Route>
          </Route>
          <Route element={<ProtectedRoute roles={["ADMINISTRADOR"]} />}>
            <Route element={<Layout />}>
              <Route path="/admin/auditoria" element={<AdminAuditPage />} />
              <Route path="/admin/corpus" element={<AdminCorpusPage />} />
              <Route path="/admin/usuarios" element={<AdminUsuariosPage />} />
              <Route path="/admin/parametros" element={<AdminParametrosPage />} />
              <Route path="/admin/evaluacion" element={<AdminEvaluacionPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}