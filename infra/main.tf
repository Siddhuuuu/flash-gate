# FlashGate Infrastructure — Oracle Cloud Always Free Tier
# Permanent ARM VM, no cold starts, no 30-day expiry (PRD §14)

terraform {
  required_version = ">= 1.6"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 5.0"
    }
  }
}

provider "oci" {
  tenancy_ocid     = var.tenancy_ocid
  user_ocid        = var.user_ocid
  fingerprint      = var.fingerprint
  private_key_path = var.private_key_path
  region           = var.region
}

# ── Networking ──────────────────────────────────────────────────────────────

resource "oci_core_vcn" "flashgate_vcn" {
  compartment_id = var.compartment_ocid
  cidr_block     = "10.0.0.0/16"
  display_name   = "flashgate-vcn"
  dns_label      = "flashgate"
}

resource "oci_core_internet_gateway" "flashgate_igw" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.flashgate_vcn.id
  display_name   = "flashgate-igw"
  enabled        = true
}

resource "oci_core_route_table" "flashgate_rt" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.flashgate_vcn.id
  display_name   = "flashgate-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_internet_gateway.flashgate_igw.id
  }
}

resource "oci_core_security_list" "flashgate_sl" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.flashgate_vcn.id
  display_name   = "flashgate-security-list"

  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
  }

  # SSH
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options { min = 22; max = 22 }
  }
  # HTTP
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options { min = 80; max = 80 }
  }
  # HTTPS
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options { min = 443; max = 443 }
  }
}

resource "oci_core_subnet" "flashgate_subnet" {
  compartment_id    = var.compartment_ocid
  vcn_id            = oci_core_vcn.flashgate_vcn.id
  cidr_block        = "10.0.1.0/24"
  display_name      = "flashgate-subnet"
  dns_label         = "flashgatesub"
  route_table_id    = oci_core_route_table.flashgate_rt.id
  security_list_ids = [oci_core_security_list.flashgate_sl.id]
}

# ── Compute: Always Free ARM Ampere A1 (4 OCPU / 24GB — max free tier) ─────

resource "oci_core_instance" "flashgate_vm" {
  compartment_id      = var.compartment_ocid
  availability_domain = var.availability_domain
  display_name        = "flashgate-prod"
  shape                = "VM.Standard.A1.Flex"

  shape_config {
    ocpus         = 4   # Max Always Free allocation
    memory_in_gbs = 24  # Max Always Free allocation
  }

  source_details {
    source_type = "image"
    source_id   = var.ubuntu_arm_image_ocid
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.flashgate_subnet.id
    assign_public_ip = true
    hostname_label   = "flashgate"
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    user_data = base64encode(templatefile("${path.module}/cloud-init.yaml", {
      git_repo_url = var.git_repo_url
    }))
  }

  freeform_tags = {
    project = "flashgate"
    tier    = "always-free"
  }
}

# ── Reserved Public IP (permanent — no cold start, no expiry) ──────────────

resource "oci_core_public_ip" "flashgate_ip" {
  compartment_id = var.compartment_ocid
  lifetime       = "RESERVED"
  display_name   = "flashgate-reserved-ip"
  private_ip_id  = data.oci_core_private_ips.flashgate_private_ip.private_ips[0].id
}

data "oci_core_private_ips" "flashgate_private_ip" {
  ip_address = oci_core_instance.flashgate_vm.private_ip
  subnet_id  = oci_core_subnet.flashgate_subnet.id
}

# ── Block Volume for Postgres durability ────────────────────────────────────

resource "oci_core_volume" "flashgate_data" {
  compartment_id      = var.compartment_ocid
  availability_domain = var.availability_domain
  display_name        = "flashgate-data-volume"
  size_in_gbs          = 50   # Within 200GB Always Free block storage limit
}

resource "oci_core_volume_attachment" "flashgate_data_attach" {
  attachment_type = "paravirtualized"
  instance_id      = oci_core_instance.flashgate_vm.id
  volume_id        = oci_core_volume.flashgate_data.id
}
