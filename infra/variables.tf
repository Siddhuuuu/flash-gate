variable "tenancy_ocid" {
  description = "OCI tenancy OCID"
  type        = string
}

variable "user_ocid" {
  description = "OCI user OCID"
  type        = string
}

variable "fingerprint" {
  description = "API key fingerprint"
  type        = string
}

variable "private_key_path" {
  description = "Path to OCI API private key"
  type        = string
}

variable "region" {
  description = "OCI region"
  type        = string
  default     = "ap-mumbai-1"
}

variable "compartment_ocid" {
  description = "Compartment OCID to deploy into"
  type        = string
}

variable "availability_domain" {
  description = "Availability domain for the ARM instance"
  type        = string
}

variable "ubuntu_arm_image_ocid" {
  description = "OCID of Ubuntu 24.04 ARM (aarch64) image for the region"
  type        = string
}

variable "ssh_public_key" {
  description = "SSH public key for instance access"
  type        = string
}

variable "git_repo_url" {
  description = "Git repository URL for cloning FlashGate on the Oracle VM"
  type        = string
}
