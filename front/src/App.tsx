import { Routes, Route, Navigate, Outlet } from "react-router";

import { AppLayout } from "./layouts/AppLayout.tsx";

import Login from "./pages/public/login.tsx"
import Register from "./pages/public/register.tsx"
import ConfirmAccount from "./pages/public/confirmAccount.tsx";
import OidcCallback from "./pages/public/oidcCallback.tsx";

import Dashboard from "./pages/protected/dashboard.tsx"
import Services from "./pages/protected/services.tsx"
import Workflows from "./pages/protected/workflows.tsx"
import Settings from "./pages/protected/settings.tsx";

import NotFound from "./pages/public/notFound.tsx"

import { auth } from "./auth.tsx"

function RootRedirect() {
    return <Navigate to={auth.isAuthenticated() ? "/dashboard" : "/login"} replace />;
}

function PublicOnlyRoute() {
    if (auth.isAuthenticated()) {
      return <Navigate to="/dashboard" replace />;
    }
    return <Outlet />
}

function ProtectedOnlyRoute() {
    if (!auth.isAuthenticated()) {
      return <Navigate to="/login" replace />;
    }
    return <Outlet />
}

export default function App() {

    return (
      <Routes>
        <Route path="/" element={<RootRedirect />} />

        <Route element={<ProtectedOnlyRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/services" element={<Services />} />
            <Route path="/workflows" element={<Workflows />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Route>

        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/confirmAccount" element={<ConfirmAccount />} />
          <Route path="/oidcCallback" element={<OidcCallback />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    );
}
