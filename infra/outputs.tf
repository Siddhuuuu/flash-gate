output "instance_public_ip" {
  description = "Reserved public IP — permanent, survives reboots"
  value       = oci_core_public_ip.flashgate_ip.ip_address
}

output "instance_id" {
  value = oci_core_instance.flashgate_vm.id
}

output "ssh_command" {
  value = "ssh ubuntu@${oci_core_public_ip.flashgate_ip.ip_address}"
}
