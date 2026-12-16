import {
  isDtiAdminProvisioningRequested,
  runDtiAdminProvisioning,
} from "./provision-dti-admin.js";

if (!isDtiAdminProvisioningRequested()) {
  console.error(
    "[DTI Admin provisioning] Set the secure DTI provisioning environment before running this command."
  );
  process.exitCode = 1;
} else {
  void runDtiAdminProvisioning().catch(() => {
    process.exitCode = 1;
  });
}
