terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "region" { type = string }
variable "image_uri" { type = string }
variable "subnet_ids" { type = list(string) }
variable "security_group_ids" { type = list(string) }
variable "execution_role_arn" { type = string }
variable "task_role_arn" { type = string }
variable "bigquery_project" { type = string }
variable "bigquery_dataset" { type = string }

provider "aws" { region = var.region }

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/flight-weather-api"
  retention_in_days = 14
}

resource "aws_ecs_cluster" "main" { name = "flight-weather" }

resource "aws_ecs_task_definition" "api" {
  family                   = "flight-weather-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arn
  container_definitions = jsonencode([{
    name = "api", image = var.image_uri, essential = true,
    portMappings = [{ containerPort = 8000, protocol = "tcp" }],
    environment = [
      { name = "WAREHOUSE_PROVIDER", value = "bigquery" },
      { name = "BIGQUERY_PROJECT", value = var.bigquery_project },
      { name = "BIGQUERY_DATASET", value = var.bigquery_dataset }
    ],
    logConfiguration = { logDriver = "awslogs", options = {
      awslogs-group = aws_cloudwatch_log_group.api.name,
      awslogs-region = var.region, awslogs-stream-prefix = "api"
    } }
  }])
}

resource "aws_ecs_service" "api" {
  name            = "flight-weather-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 1
  launch_type     = "FARGATE"
  network_configuration {
    subnets          = var.subnet_ids
    security_groups  = var.security_group_ids
    assign_public_ip = false
  }
}
