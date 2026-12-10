import React from 'react';
import { AccessDenied } from '../../components/security/AccessDenied';

export const UnauthorizedPage: React.FC = () => (
  <AccessDenied
    title="403 • Unauthorized Access"
    message="Your authenticated account does not hold the role or server-granted permissions required to access this Civiora workspace."
  />
);

export default UnauthorizedPage;
